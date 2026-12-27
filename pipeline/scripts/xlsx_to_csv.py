import zipfile,re,sys,xml.etree.ElementTree as ET
p=sys.argv[1]; z=zipfile.ZipFile(p)
print([n for n in z.namelist() if 'sheet' in n or 'workbook' in n][:15])
NS='{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'
ss=[]
if 'xl/sharedStrings.xml' in z.namelist():
    for si in ET.fromstring(z.read('xl/sharedStrings.xml')):
        ss.append(''.join(t.text or '' for t in si.iter(NS+'t')))
wb=ET.fromstring(z.read('xl/workbook.xml'))
print('sheets',[s.get('name') for s in wb.iter(NS+'sheet')])
root=ET.fromstring(z.read('xl/worksheets/sheet2.xml'))
rows=[]
for r in root.iter(NS+'row'):
    cells={}
    for c in r.iter(NS+'c'):
        ref=re.match(r'[A-Z]+',c.get('r')).group(); v=c.find(NS+'v'); isx=c.find(NS+'is')
        if isx is not None: val=''.join(t.text or '' for t in isx.iter(NS+'t'))
        elif v is None: val=''
        elif c.get('t')=='s': val=ss[int(v.text)]
        else: val=v.text
        cells[ref]=val
    rows.append(cells)
hdr=rows[0]; cols=sorted(hdr,key=lambda x:(len(x),x))
print('NCOLS',len(cols),'NROWS',len(rows)-1)
for c in cols: print(' ',c,'=',hdr[c])
import csv
with open(sys.argv[2],'w',newline='') as f:
    w=csv.writer(f); w.writerow([hdr[c] for c in cols])
    for r in rows[1:]: w.writerow([r.get(c,'') for c in cols])
