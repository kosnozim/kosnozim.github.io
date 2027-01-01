# Собирает data.json для страницы «Фэнтези-дуэль». С --if-needed молчит, если матчей рядом нет.
import json,subprocess,sys,datetime,os,re,tempfile
from concurrent.futures import ThreadPoolExecutor
B='https://fantasy.premierleague.com/api/'
def g(p):
    for _ in range(3):
        r=subprocess.run(['curl','-sS','-m','30',B+p],capture_output=True,text=True)
        try: return json.loads(r.stdout)
        except Exception: pass
    raise SystemExit('fail '+p)
ME=2953071
MEM=os.path.join(tempfile.gettempdir(),'fpl-mem');os.makedirs(MEM,exist_ok=True)
def gc(p): # завершённые туры не меняются: берём их один раз за запуск робота
    f=os.path.join(MEM,re.sub(r'\W+','_',p))
    if os.path.exists(f): return json.load(open(f))
    x=g(p);json.dump(x,open(f,'w'));return x
now=datetime.datetime.now(datetime.timezone.utc)
if '--if-needed' in sys.argv and (now.hour+5)%24 not in(9,10,11):
    ks=[f['kickoff_time'] for f in g('fixtures/') if f['kickoff_time']]
    if not any(0<=(now-datetime.datetime.fromisoformat(k.replace('Z','+00:00'))).total_seconds()<4*3600 for k in ks):
        print('SKIP');raise SystemExit
if '--check-live' in sys.argv: # 0, если матч идёт прямо сейчас
    raise SystemExit(0 if any(f['started'] and not f['finished_provisional'] for f in g('fixtures/')) else 1)
b=g('bootstrap-static/'); cur=next(e['id'] for e in b['events'] if e['is_current'])
me=g(f'entry/{ME}/')
L=[l for l in me['leagues']['classic'] if l['league_type']=='x' and (l.get('rank_count') or 999999)<=50]
leagues=[];ids={}
for l in L:
    s=g(f"leagues-classic/{l['id']}/standings/")['standings']['results']
    leagues.append({'id':l['id'],'name':l['name'],'e':[x['entry'] for x in s]})
    for x in s: ids[x['entry']]=x['entry_name']
gws=[cur-1,cur] if cur>1 else [cur]
live={w:{x['id']:x['stats'] for x in g(f'event/{w}/live/')['elements']} for w in gws}
fx={w:g(f'fixtures/?event={w}') for w in gws+[w for w in range(cur+1,cur+7) if w<=38]}
def team(i):
    h=g(f'entry/{i}/history/'); P={}
    for w in gws:
        p=g(f'entry/{i}/event/{w}/picks/')
        P[w]={'chip':p.get('active_chip'),'cost':p['entry_history']['event_transfers_cost'],'p':[[x['element'],x['multiplier'],int(x['is_captain']),int(x['is_vice_captain'])] for x in p['picks']]} if 'picks' in p else None
    tr={w:[[],[]] for w in gws}
    for x in reversed(g(f'entry/{i}/transfers/')):
        if x['event'] in tr:
            I,O=tr[x['event']];a,o=x['element_in'],x['element_out']
            I.remove(o) if o in I else O.append(o)
            O.remove(a) if a in O else I.append(a)
    return i,{'tr':tr,'n':ids[i],'h':[[x['event'],x['points'],x['total_points'],x['overall_rank'],x['points_on_bench'],x['event_transfers_cost']] for x in h['current']],'chips':[[c['name'],c['event']] for c in h['chips']],'picks':P}
with ThreadPoolExecutor(6) as ex: T=dict(ex.map(team,ids))
EL={p['id']:p for p in b['elements']}
tm={t['id']:t['short_name'] for t in b['teams']}
done=max([e['id'] for e in b['events'] if e['finished']],default=0)
# ---------- прогноз: коэффициенты букмекеров + история игроков (модель обучена на сезонах 2022-27)
import csv,io,time
import fpl_model as FM
HERE=os.path.dirname(os.path.abspath(__file__));MODEL=json.load(open(os.path.join(HERE,'model.json')));ST=json.load(open(os.path.join(HERE,'prior.json')))
def odds_csv(u): # football-data.co.uk, не чаще раза в 30 минут
    f=os.path.join(MEM,re.sub(r'\W+','_',u))
    if not os.path.exists(f) or time.time()-os.path.getmtime(f)>1800:
        x=subprocess.run(['curl','-sSL','-m','30','https://www.football-data.co.uk/'+u],capture_output=True).stdout.decode('utf-8-sig','ignore')
        if x.startswith('Div'): open(f,'w').write(x)
    try: return [q for q in csv.DictReader(io.StringIO(open(f).read())) if q['Div']=='E0']
    except Exception: return []
SN={'Man United':'Man Utd','Tottenham':'Spurs','Coventry':'Coventry City','Hull':'Hull City','Ipswich':'Ipswich Town','Sheffield United':'Sheffield Utd'}
tid={t['name']:t['id'] for t in b['teams']};tt=lambda n:tid.get(SN.get(n,n)) or tid.get(n)
yr=int(b['events'][0]['deadline_time'][2:4]);OG={};WIN={};obs=[]
for q in odds_csv(f'mmz4281/{yr:02d}{yr+1:02d}/E0.csv')+odds_csv('fixtures.csv'):
    try:
        v=[float(q[k]) for k in('AvgH','AvgD','AvgA','Avg>2.5','Avg<2.5')];k=(tt(q['HomeTeam']),tt(q['AwayTeam']))
        if None in k: continue
        OG[k]=FM.odds_goals(*v);z=sum(1/x for x in v[:3]);WIN[k]=[round(100/x/z) for x in v[:3]]
        ago=max(0,(now.date()-datetime.datetime.strptime(q['Date'],'%d/%m/%Y').date()).days/7);obs.append((*k,*OG[k],ago))
    except (ValueError,KeyError,ZeroDivisionError): pass
RT=FM.ratings(obs) if len(obs)>20 else (.33,.12,{},{})
goals=lambda h,a:OG.get((h,a)) or FM.rate_goals(RT,h,a)   # коэффициента ещё нет: сила команд по прошлым
def feed(w,ok=lambda i:True):
    for x in (gc if w<=done else g)(f'event/{w}/live/')['elements']:
        e=EL.get(x['id']);t=x['stats']
        if e and ok(x['id']): FM.update(ST.setdefault(str(e['code']),FM.new()),t['minutes'],t['starts'],float(t['expected_goals']),float(t['expected_assists']),t['total_points'],t['bps'],t['saves'],t['defensive_contribution'])
sl=sorted(float(e['selected_by_percent']) for e in b['elements'])
import bisect
SUP={};SP={};import math
# правки по новостям: действуют, пока не завершён следующий тур
NEWS={x['id']:x for x in json.load(open(os.path.join(HERE,'news.json'))) if x['after']==done}
def forecast(w):
    o={};sp=SP.setdefault(w,{})
    for i,e in EL.items():
        S=ST.get(str(e['code']));y=0.
        ch=e['chance_of_playing_this_round'] if w==cur else e['chance_of_playing_next_round'] if w==cur+1 else 0 if e['status']=='u' else None
        if S and S['s'][1][1]>.5 and ch!=0:
            sel=bisect.bisect_left(sl,float(e['selected_by_percent']))/len(sl)
            for f in fx[w]:
                if e['team'] not in(f['team_h'],f['team_a']): continue
                hm=int(f['team_h']==e['team']);l=goals(f['team_h'],f['team_a']);lf,la=l if hm else l[::-1]
                v=FM.feats(S,e['element_type'],e['now_cost']/10,sel,hm,lf,la);q=FM.predict(MODEL,v)
                if v[9]>=30: q=(q+MODEL['i']+sum(a*c for a,c in zip(MODEL['c'],v)))/2
                q=max(0,q);ps=1/(1+math.exp(-FM.predict(MODEL['s'],v)));nw=NEWS.get(i,{}).get('p',{}).get(str(w))
                if nw or (w<=cur+1 and v[9]<65):
                    u=v[:];k=FM.NAMES.index
                    mm=max(.1,(v[9]*.65+v[10]*.35)/90);full=80/90
                    for a,c in(('lm',85),('m4',80),('m12',max(v[10],75)),('s4',1),('s12',1),('p4',max(v[k('p4')],v[k('p4')]/mm*full)),('p12',max(v[k('p12')],v[k('p12')]/mm*full)),('gpts',v[k('gpts')]/mm*full),('apts',v[k('apts')]/mm*full),('struct',v[k('struct')]/mm*full),('bk',8),('pm',80),('z',0)): u[k(a)]=c
                    z=FM.predict(MODEL,u);z=max(0,(z+MODEL['i']+sum(a*c for a,c in zip(MODEL['c'],u)))/2);SUP.setdefault(w,{})[i]=round(z,1)
                    if nw: q=max(0,q+(nw-ps)*max(0,z-1));ps=nw
                y+=q;sp[i]=round(ps*(100 if ch is None else ch))
        o[i]=round(y*(100 if ch is None else ch)/100,1)
    return o
for w in range(1,done+1): feed(w)
FC={cur:forecast(cur)} if cur>done else {}
over={t for f in fx[cur] if f['finished_provisional'] for t in(f['team_h'],f['team_a'])}
if cur>done: feed(cur,lambda i:EL[i]['team'] in over)
for w in fx:
    if w>cur: FC[w]=forecast(w)
# что было бы: лучший капитан и лучшая одиннадцать по каждому завершённому туру
W=[]
def week(w):
    k=gc(f'entry/{ME}/event/{w}/picks/')
    if 'picks' not in k: return None
    L={x['id']:x['stats']['total_points'] for x in gc(f'event/{w}/live/')['elements']}
    P=[(p['element'],p['multiplier'],L.get(p['element'],0)) for p in k['picks']]
    on=[p for p in P if p[1]];cap=max(on,key=lambda p:p[1]);N=lambda i:EL[i]['web_name'];act=sum(p[2] for p in on)
    by={t:sorted([p for p in P if EL[p[0]]['element_type']==t],key=lambda p:(-p[2],-p[1])) for t in(1,2,3,4)}
    opt=max(([*by[1][:1],*by[2][:d],*by[3][:m],*by[4][:10-d-m]] for d in range(3,6) for m in range(2,6) if 1<=10-d-m<=3),key=lambda x:(sum(p[2] for p in x),sum(1 for p in x if p[1]))) if len(on)<=11 else P
    best=max(opt,key=lambda p:(p[2],p[1]));mu=max(2,cap[1]);so=sum(p[2] for p in opt);oi={p[0] for p in opt}
    return {'g':w,'cap':N(cap[0]),'cp':cap[2],'best':N(best[0]),'bp':best[2],'fact':act+(cap[1]-1)*cap[2],'ideal':so+(mu-1)*best[2],'cl':(mu-1)*best[2]-(cap[1]-1)*cap[2],'bl':so-act,'x':mu,'p':[[N(a),tm[EL[a]['team']],EL[a]['element_type'],v,c,int(a in oi),int(a==best[0])] for a,c,v in P]}
with ThreadPoolExecutor(6) as ex: W=[x for x in ex.map(week,range(1,done+1)) if x]
# за счёт чего набирают: капитан, остальные, штрафы по каждому туру для всех команд лиг.
# прошлые туры берём из прежнего data.json, последний завершённый считаем заново
try: old=json.load(open('data.json')).get('duel2',{})
except Exception: old={}
def duel(i):
    R=[x for x in old.get(str(i),[]) if x[0]<done];have={x[0] for x in R}
    for w in [h['event'] for h in H0[i] if h['event']<=done and h['event'] not in have]:
        k=gc(f'entry/{i}/event/{w}/picks/')
        if 'picks' not in k: continue
        L={x['id']:x['stats']['total_points'] for x in gc(f'event/{w}/live/')['elements']};on=[p for p in k['picks'] if p['multiplier']]
        c=max(on,key=lambda p:p['multiplier']);R.append([w,EL[c['element']]['web_name'],L.get(c['element'],0)*(c['multiplier']-1),sum(L.get(p['element'],0) for p in on),k['entry_history']['event_transfers_cost']])
    return i,sorted(R)
H0={i:[{'event':x[0]} for x in t['h']] for i,t in T.items()}
with ThreadPoolExecutor(8) as ex: DU=dict(ex.map(duel,T))
# состав к следующему туру, цены продажи и рынок (Free Hit откатывается)
mc=dict((c[1],c[0]) for c in T[ME]['chips']);base=cur-1 if mc.get(cur)=='freehit' else cur
k=g(f'entry/{ME}/event/{base}/picks/');buy={}
for x in reversed(g(f'entry/{ME}/transfers/')):
    if mc.get(x['event'])!='freehit' and x['event']<=cur: buy[x['element_in']]=x['element_in_cost']
def sell(i):
    n=EL[i]['now_cost'];c=buy.get(i,n-EL[i]['cost_change_start']);return c+(n-c)//2 if n>c else n
squad=[[p['element'],sell(p['element'])] for p in k['picks']]
market=[p['id'] for t in(1,2,3,4) for p in sorted([p for p in b['elements'] if p['element_type']==t and p['status']=='a' and p['can_transact'] and p['minutes']>=36*done],key=lambda p:-sum(FC[w][p['id']] for w in FC if cur<w<cur+4))[:30]]
chips=[[c['name'],c['start_event'],c['stop_event'],c['number']] for c in b['chips']]
used={p[0] for t in T.values() for w in gws if t['picks'][w] for p in t['picks'][w]['p']}|{i for t in T.values() for w in gws for s in t['tr'][w] for i in s}|set(market)|{i for i,_ in squad}
def opp(tid,w): return [[tm[f['team_a'] if f['team_h']==tid else f['team_h']],int(f['team_h']==tid),f['team_h_difficulty'] if f['team_h']==tid else f['team_a_difficulty'],f['kickoff_time'],int(bool(f['started'])),int(bool(f['finished_provisional']))] for f in fx[w] if tid in(f['team_h'],f['team_a'])]
K=['minutes','goals_scored','assists','clean_sheets','saves','bonus','defensive_contribution','yellow_cards','red_cards']
pl={}
for p in b['elements']:
    if p['id'] in used:
        pl[p['id']]={'n':p['web_name'],'t':tm[p['team']],'pos':p['element_type'],'f':p['form'],'ep':p['ep_this'],'pg':p['points_per_game'],'ch':p['chance_of_playing_next_round'],'c':p['now_cost'],'own':p['selected_by_percent'],'st':p['status'],'news':p['news'],'fx':{w:opp(p['team'],w) for w in fx},'pts':{w:live[w].get(p['id'],{}).get('total_points',0) for w in gws},'s':{w:[live[w].get(p['id'],{}).get(k,0) for k in K] for w in gws}}
# прогноз: до стартового свистка игрока пересчитывается, потом заморожен
PR={}
for path in(os.path.join(os.path.dirname(os.path.abspath(__file__)),'pred-seed.json'),'data.json'):
    try: x=json.load(open(path))
    except Exception: continue
    for w,v in (x.get('pred2',{}) if path=='data.json' else x).items(): PR.setdefault(w,{}).update(v)
for w,v in FC.items():
    q=PR.setdefault(str(w),{})
    for i,p in pl.items():
        if str(i) in q and any(x[4] for x in p['fx'].get(w,[])): continue
        q[str(i)]=v[i]
PR={w:v for w,v in PR.items() if int(w)>=cur-1}
# матчи текущего тура: счёт, минута, события, предварительные бонусы
LV=[];nmv=lambda i:EL[i]['web_name']
team_of={p['id']:p['team'] for p in b['elements']}
for f in sorted(fx[cur],key=lambda f:(f['kickoff_time'] or 'z',f['id'])):
    st={x['identifier']:x for x in f['stats']}
    evs=[[k,sd,x['element'],nmv(x['element']),x['value']] for k in('goals_scored','own_goals','assists','penalties_missed','penalties_saved','red_cards') if k in st for sd in('h','a') for x in st[k][sd]]
    bp=sorted([(x['value'],x['element']) for sd in('h','a') for x in st.get('bps',{}).get(sd,[])],reverse=True)
    bon=[]
    if f['started']:
        for v,i in bp:
            above=sum(1 for w,_ in bp if w>v)
            if above<3: bon.append([i,nmv(i),3-above,v])
    mins=max([live[cur].get(i,{}).get('minutes',0) for i,t in team_of.items() if t in(f['team_h'],f['team_a'])] or [0])
    LV.append({'id':f['id'],'h':tm[f['team_h']],'a':tm[f['team_a']],'od':WIN.get((f['team_h'],f['team_a'])),'xg':[round(x,1) for x in goals(f['team_h'],f['team_a'])],'hs':f['team_h_score'],'as':f['team_a_score'],'ko':f['kickoff_time'],'st':int(bool(f['started'])),'fp':int(bool(f['finished_provisional'])),'m':min(90,max(f['minutes'] or 0,mins)),'ev':evs,'bon':bon})
ev=next((e for e in b['events'] if e['id']==cur+1),None)
json.dump({'me':ME,'cur':cur,'gws':gws,'done':done,'what':W,'duel2':DU,'lv':LV,'sup':{w:{i:x for i,x in v.items() if i in pl} for w,v in SUP.items()},'start':{w:{i:x for i,x in v.items() if i in pl} for w,v in SP.items()},'news':{i:x['note'] for i,x in NEWS.items()},'pred2':PR,'squad':squad,'bank':k['entry_history']['bank'],'market':market,'chips':chips,'at':now.strftime('%Y-%m-%dT%H:%MZ'),'next':ev and ev['deadline_time'],'avg':{e['id']:e['average_entry_score'] for e in b['events']},'leagues':leagues,'teams':T,'pl':pl},open('data.json','w'),ensure_ascii=False,separators=(',',':'))
print('OK',cur)
