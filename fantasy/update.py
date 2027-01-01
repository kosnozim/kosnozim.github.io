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
# что было бы: лучший капитан и лучшая одиннадцать по каждому завершённому туру
W=[]
done=max([e['id'] for e in b['events'] if e['finished']],default=0)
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
# за счёт чего набирают те, кто впереди или догоняет: капитан, остальные, штрафы
tt=lambda i:next((x[2] for x in reversed(T[i]['h']) if x[0]<=done),0)
aim={ME}
for l in leagues:
    o=sorted([i for i in l['e'] if i!=ME],key=tt);aim|=set([i for i in o if tt(i)>tt(ME)][:5])|set([i for i in o if tt(i)<=tt(ME)][-2:])
def duel(i):
    R=[];P={}
    for w in range(max(1,done-5),done+1):
        k=gc(f'entry/{i}/event/{w}/picks/')
        if 'picks' not in k: continue
        L={x['id']:x['stats']['total_points'] for x in gc(f'event/{w}/live/')['elements']};on=[p for p in k['picks'] if p['multiplier']]
        c=max(on,key=lambda p:p['multiplier']);R.append([w,EL[c['element']]['web_name'],L.get(c['element'],0)*(c['multiplier']-1),sum(L.get(p['element'],0) for p in on),k['entry_history']['event_transfers_cost']])
        for p in on: P[p['element']]=P.get(p['element'],0)+L.get(p['element'],0)
    return i,{'r':R,'p':{EL[a]['web_name']+'|'+str(a):v for a,v in P.items()}}
with ThreadPoolExecutor(6) as ex: DU=dict(ex.map(duel,aim))
# состав к следующему туру, цены продажи и рынок (Free Hit откатывается)
mc=dict((c[1],c[0]) for c in T[ME]['chips']);base=cur-1 if mc.get(cur)=='freehit' else cur
k=g(f'entry/{ME}/event/{base}/picks/');buy={}
for x in reversed(g(f'entry/{ME}/transfers/')):
    if mc.get(x['event'])!='freehit' and x['event']<=cur: buy[x['element_in']]=x['element_in_cost']
def sell(i):
    n=EL[i]['now_cost'];c=buy.get(i,n-EL[i]['cost_change_start']);return c+(n-c)//2 if n>c else n
squad=[[p['element'],sell(p['element'])] for p in k['picks']]
market=[p['id'] for t in(1,2,3,4) for p in sorted([p for p in b['elements'] if p['element_type']==t and p['status']=='a' and p['can_transact'] and p['minutes']>=36*done],key=lambda p:-.6*float(p['points_per_game'])-.4*float(p['form']))[:30]]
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
    for w,v in (x.get('pred',{}) if path=='data.json' else x).items(): PR.setdefault(w,{}).update(v)
for w in[w for w in(cur,cur+1) if w<=38]:
    q=PR.setdefault(str(w),{})
    for i,p in pl.items():
        F=p['fx'].get(w,[])
        if any(x[4] for x in F) and str(i) in q: continue
        ch=EL[i]['chance_of_playing_this_round' if w==cur else 'chance_of_playing_next_round']
        q[str(i)]=round((.6*float(p['pg'])+.4*float(p['f']))*(100 if ch is None else ch)/100*sum([0,1.25,1.15,1,.85,.7][x[2]]*(1.05 if x[1] else .95) for x in F),1)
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
    LV.append({'id':f['id'],'h':tm[f['team_h']],'a':tm[f['team_a']],'hs':f['team_h_score'],'as':f['team_a_score'],'ko':f['kickoff_time'],'st':int(bool(f['started'])),'fp':int(bool(f['finished_provisional'])),'m':min(90,max(f['minutes'] or 0,mins)),'ev':evs,'bon':bon})
ev=next((e for e in b['events'] if e['id']==cur+1),None)
json.dump({'me':ME,'cur':cur,'gws':gws,'done':done,'what':W,'duel':DU,'lv':LV,'pred':PR,'squad':squad,'bank':k['entry_history']['bank'],'market':market,'chips':chips,'at':now.strftime('%Y-%m-%dT%H:%MZ'),'next':ev and ev['deadline_time'],'avg':{e['id']:e['average_entry_score'] for e in b['events']},'leagues':leagues,'teams':T,'pl':pl},open('data.json','w'),ensure_ascii=False,separators=(',',':'))
print('OK',cur)
