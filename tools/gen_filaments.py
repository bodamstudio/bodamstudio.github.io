import json,re
from fetch import flat
C=json.load(open(os.path.join(os.path.dirname(__file__),'colors.json')))['data']
tmpl=json.load(open('/home/claude/samples/bambu_X2D_정품템플릿_2필라멘트.json'))['template']
n0=len(tmpl['filament_colour'])
FK=set(json.load(open('/home/claude/repo/web/bambu_data.json'))['filkeys'])
# 필라멘트별 배열 키 (템플릿에서 필라멘트 수의 배수 길이)
perkeys={k for k,v in tmpl.items() if isinstance(v,list) and v and len(v)%n0==0 and (k in FK or k.startswith('filament_'))}
perkeys-= {'flush_volumes_matrix','different_settings_to_system','filament_map_2','filament_extruder_variant','filament_self_index','filament_colour','filament_multi_colour','flush_volumes_vector'}
PROF={'Support for PLA/PETG':'Bambu Support For PLA/PETG','Support for PA/PET':'Bambu Support For PA/PET','Support for PLA':'Bambu Support For PLA','Support for ABS':'Bambu Support for ABS','ASA Aero':'Bambu ASA-Aero'}
def group(t):
    if t.startswith('Support') or t=='PVA': return '서포트'
    if t.startswith('PLA'): return 'PLA'
    if t.startswith('PETG'): return 'PETG'
    if t.startswith('ABS') or t.startswith('ASA'): return 'ABS·ASA'
    if t.startswith('TPU'): return 'TPU'
    return '엔지니어링'
base=flat('filament','Bambu PLA Basic @BBL X2D 0.4 nozzle')
order=[]; types={}
for e in C:
    t=e['fila_type']
    if t not in types: types[t]={'t':t,'g':group(t),'colors':[]}; order.append(t)
    nm=e['fila_color_name'].get('ko') or e['fila_color_name'].get('en')
    hx=[h[:7].upper() for h in e['fila_color']]
    k={'单色':'s','渐变色':'g','多拼色':'m'}.get(e['fila_color_type'],'s')
    types[t]['colors'].append({'n':nm,'h':hx,'k':k,'c':e['fila_color_code']})
mats={}; miss=[]
for t in order:
    pname=PROF.get(t,'Bambu '+t)+' @BBL X2D 0.4 nozzle'
    f=flat('filament',pname)
    if f is None:
        types[t]['p']=None; types[t]['note']='X2D 0.4 노즐 공식 프로필이 없어요'; miss.append(t); continue
    types[t]['p']=pname
    diff={}
    for k in perkeys:
        if k not in f: continue
        v=f[k] if isinstance(f[k],list) else [f[k]]
        b=base.get(k); b=b if isinstance(b,list) else ([b] if b is not None else None)
        if v!=b: diff[k]=[str(x) for x in v]
    diff['filament_settings_id']=[pname]
    if f.get('filament_id'): diff['filament_ids']=[f['filament_id'] if isinstance(f['filament_id'],str) else f['filament_id'][0]]
    mats[t]=diff
    info={}
    for k in ['nozzle_temperature','nozzle_temperature_range_low','nozzle_temperature_range_high','hot_plate_temp','textured_plate_temp','required_nozzle_HRC','filament_type','filament_is_support']:
        if k in f: v=f[k]; info[k]=v[0] if isinstance(v,list) else v
    types[t]['info']=info
out={'types':[types[t] for t in order],'mats':mats}
json.dump(out,open('/home/claude/repo/web/bambu_filaments.json','w'),ensure_ascii=False,separators=(',',':'))
print('types',len(order),'colors',sum(len(types[t]['colors']) for t in order),'missing',miss)
print('diff sizes',{t:len(v) for t,v in list(mats.items())[:12]})
import os; print('bytes',os.path.getsize('/home/claude/repo/web/bambu_filaments.json'))
print(json.dumps({t:types[t]['info'] for t in ['PETG HF','ABS','TPU for AMS','PA6-CF','PLA Silk+']},ensure_ascii=False))
