"""Прогноз очков FPL: общая часть для обучения и для сайта. Только стандартная библиотека.
Коэффициенты букмекеров -> ожидаемые голы команд; история игрока (с прошлыми сезонами) -> признаки; деревья -> очки."""
import math
HL=(4,12,40)                      # полураспад истории в матчах
KEYS=('w','min','st','xg','xa','pts','bps','sav','dcm','dc')
GP=[0,10,6,5,4];CP=[0,4,4,1,0]    # очки за гол и сухой матч: вратарь, защитник, полузащитник, нападающий
def new(): return {'n':0,'lm':0,'z':0,'q':None,'bk':20,'pm':0,'s':[[0.0]*len(KEYS) for _ in HL]}
def update(S,m,st,xg,xa,pts,bps,sav,dc):
    "dc=None, если сезон без очков за защитные действия"
    # пропуск 3+ матчей и возвращение: считаем паузу травмой и возвращаем минуты, какими они были до неё
    if m==0:
        if S.get('z',0)==0: S['q']=[a[:] for a in S['s']]
        S['z']=S.get('z',0)+1
    else:
        if S.get('z',0)>=3 and S.get('q'): S['s']=S['q'];S['bk']=0;a=S['s'][0];S['pm']=a[1]/a[0] if a[0] else 0
        S['z']=0;S['q']=None;S['bk']=min(20,S.get('bk',20)+1)
    S['n']+=1;S['lm']=m;v=[1,m,st,xg,xa,pts,bps,sav,0 if dc is None else m,dc or 0]
    for h,a in zip(HL,S['s']):
        d=.5**(1/h)
        for k in range(len(v)): a[k]=a[k]*d+v[k]
def pois(l,n=11):
    p=[math.exp(-l)]
    for k in range(1,n): p.append(p[-1]*l/k)
    return p
def odds_goals(h,d,a,o,u):
    "ожидаемые голы хозяев и гостей из коэффициентов 1X2 и тотала 2.5, маржа убрана"
    s=1/h+1/d+1/a;ph,pa=1/h/s,1/a/s;po=(1/o)/(1/o+1/u)
    lo,hi=.5,7
    for _ in range(40):
        t=(lo+hi)/2
        if 1-math.exp(-t)*(1+t+t*t/2)<po: lo=t
        else: hi=t
    lo,hi=-t+.1,t-.1
    for _ in range(40):
        x=(lo+hi)/2;A,B=pois((t+x)/2),pois((t-x)/2);w=l=c=0
        for i,p in enumerate(A):
            w+=p*c;c+=B[i]
        c=0
        for i,p in enumerate(B):
            l+=p*c;c+=A[i]
        if w-l<ph-pa: lo=x
        else: hi=x
    return (t+x)/2,(t-x)/2
def ratings(M,hl=8,ridge=.5):
    "M: [(хозяева, гости, голы хозяев, голы гостей, сколько туров назад)] -> сила атаки и защиты команд"
    T={t for m in M for t in m[:2]};at={t:0. for t in T};de={t:0. for t in T};mu=math.log(1.35);hm=.12
    Z=[(h,a,math.log(x),math.log(y),.5**(g/hl)) for h,a,x,y,g in M];W=sum(z[4] for z in Z)
    for _ in range(40): # по очереди: общий уровень и поле, атака, защита
        e1=sum(w*((x-at[h]-de[a])+(y-at[a]-de[h]))/2 for h,a,x,y,w in Z)/W;e2=sum(w*((x-at[h]-de[a])-(y-at[a]-de[h]))/2 for h,a,x,y,w in Z)/W;mu,hm=e1,e2
        for A,B,at_ in((at,de,True),(de,at,False)):
            n=dict.fromkeys(T,0.);v=dict.fromkeys(T,ridge)
            for h,a,x,y,w in Z:
                p,q=(h,a) if at_ else (a,h)
                n[p]+=w*(x-mu-hm-B[q]);v[p]+=w;n[q]+=w*(y-mu+hm-B[p]);v[q]+=w
            for t in T: A[t]=n[t]/v[t]
    return mu,hm,at,de
def rate_goals(R,h,a):
    mu,hm,at,de=R;f=lambda d,t:d.get(t,0.)
    return math.exp(mu+hm+f(at,h)+f(de,a)),math.exp(mu-hm+f(at,a)+f(de,h))
NAMES=['pos','price','sel','home','lf','la','pcs','n','lm','m4','m12','m40','s4','s12','p4','p12','p40','xg','xa','bps','sav','dc','xg40','xa40','gpts','apts','struct','z','bk','pm']
PX=[0,.005,.05,.13,.33];PA=[0,.01,.07,.13,.11]
def feats(S,pos,price,sel,home,lf,la,hasdc=True):
    a,b,c=S['s'];r=lambda q,k,pr,kk:(q[k]+pr*kk)/(q[1]/90+kk);z=lambda q,k:q[k]/q[0] if q[0] else 0.
    xg,xa=r(b,3,PX[pos],2),r(b,4,PA[pos],2);xg4,xa4=r(c,3,PX[pos],3),r(c,4,PA[pos],3)
    m4,m12,m40=z(a,1),z(b,1),z(c,1);mm=(m4*.65+m12*.35)/90;pcs=math.exp(-la)
    g=(xg+xg4)/2*lf/1.4*GP[pos];s=(xa+xa4)/2*lf/1.4*3
    dc=(c[9]/(c[8]/90) if c[8]>90 else 7.) if hasdc else -1.
    sv=c[7]/(c[1]/90) if c[1]>90 else 0.
    return [pos,price,sel,home,lf,la,pcs,min(S['n'],120),S['lm'],m4,m12,m40,z(a,2),z(b,2),z(a,5),z(b,5),z(c,5),xg,xa,r(b,6,14,2),sv,dc,xg4,xa4,g*mm,s*mm,
        mm*(2+g+s+CP[pos]*pcs-(la/2*.8 if pos<3 else 0)+(la*1.1*.8 if pos==1 else 0)),
        min(S.get('z',0),10),min(S.get('bk',20),8),S.get('pm',0) if S.get('bk',20)<8 else m4]
def predict(model,x):
    "model: {'b':смещение,'t':[дерево]}, узел: [признак, порог, влево, вправо] или число"
    y=model['b']
    for t in model['t']:
        n=t[0]
        while type(n) is list: n=t[n[2] if x[n[0]]<=n[1] else n[3]]
        y+=n
    return y
