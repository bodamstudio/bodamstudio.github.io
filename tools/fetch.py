import json,urllib.request,urllib.parse,sys,os
B='https://raw.githubusercontent.com/bambulab/BambuStudio/master/resources/profiles/BBL/'
cache={}
SUB={x['name']:x['sub_path'] for x in json.load(open('/home/claude/bbl/BBL.json'))['filament_list']}
os.makedirs('raw',exist_ok=True)
def get(kind,name):
    if (kind,name) in cache: return cache[kind,name]
    fn='raw/'+kind+'_'+name.replace('/','_')+'.json'
    if os.path.exists(fn): d=json.load(open(fn))
    else:
        url=B+urllib.parse.quote(SUB[name]) if kind=='filament' and name in SUB else B+kind+'/'+urllib.parse.quote(name)+'.json'
        try: d=json.load(urllib.request.urlopen(url)); json.dump(d,open(fn,'w'))
        except Exception as e:
            # 일부는 하위 폴더(base 등)에 있음
            d=None
            for sub in ['base/']:
                try: d=json.load(urllib.request.urlopen(B+kind+'/'+sub+urllib.parse.quote(name)+'.json')); json.dump(d,open(fn,'w')); break
                except Exception: pass
            if d is None: print('MISS',kind,name,e,file=sys.stderr)
    cache[kind,name]=d; return d
def flat(kind,name):
    d=get(kind,name)
    if d is None: return None
    base={}
    if d.get('inherits'): base=flat(kind,d['inherits']) or {}
    out=dict(base); out.update(d); return out
if __name__=='__main__':
    f=flat('filament','Bambu PLA Basic @BBL X2D 0.4 nozzle'); json.dump(f,open('pla_basic_flat.json','w'),ensure_ascii=False,indent=1)
    m=json.load(open('/home/claude/repo/web/bambu_data.json'))['materials']['Basic']
    same=diff=missing=0
    for k,v in m.items():
        if k not in f: missing+=1; print('missing',k,v[:2]); continue
        fv=f[k] if isinstance(f[k],list) else [f[k]]
        if fv==v: same+=1
        else: diff+=1; print('diff',k,'prof',fv,'mat',v)
    print(same,diff,missing, 'prof keys',len(f))
