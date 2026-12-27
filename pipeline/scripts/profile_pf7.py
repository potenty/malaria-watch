import csv, sys, collections as C
raw=sys.argv[1]
S={r['Sample']:r for r in csv.DictReader(open(raw+'/Pf7_samples.txt'),delimiter='\t')}
R={r['Sample']:r for r in csv.DictReader(open(raw+'/Pf7_inferred_resistance_status_classification.txt'),delimiter='\t')}
print('samples',len(S),'classified',len(R),'classified not in samples',len(set(R)-set(S)))
print('QC pass',C.Counter(r['QC pass'] for r in S.values()))
print('Exclusion',C.Counter(r['Exclusion reason'] for r in S.values()).most_common())
print('in R by QC',C.Counter(S[k]['QC pass'] for k in R))
for col in ['HRP2','HRP3','HRP2 and HRP3']: print(col,C.Counter(r[col] for r in R.values()))
print('cross',C.Counter((r['HRP2'],r['HRP3'],r['HRP2 and HRP3']) for r in R.values()).most_common())
print('Sample type',C.Counter(r['Sample type'] for r in S.values()))
print('Year',sorted(C.Counter(S[k]['Year'] for k in R).items()))
print('Pop',C.Counter(S[k]['Population'] for k in R))
cc=C.defaultdict(C.Counter)
for k,r in R.items():
    c=S[k]['Country']; cc[c]['n']+=1
    for g in ['HRP2','HRP3']: cc[c][g+':'+r[g]]+=1
for c,v in sorted(cc.items(),key=lambda x:-x[1]['n']): print(f"{c:35s}",dict(v))
a1=C.Counter((S[k]['Country'],S[k]['Admin level 1']) for k in R)
print('n admin1',len(a1),'n countries',len(cc)); print('admin1 size dist',sorted(a1.values())[:10],'...',sorted(a1.values())[-5:])
print('blank admin1',sum(1 for k in R if not S[k]['Admin level 1']))
print('studies',len(C.Counter(S[k]['Study'] for k in R)))
