#!/usr/bin/env python3
"""每月更新「各年月為基期之消費者物價總指數－稅務專用」→ test/cpi-tax.json
來源：行政院主計總處 https://www.stat.gov.tw/cp.aspx?n=2665
用法：python scripts/update_cpi.py [輸出檔，預設 test/cpi-tax.json]   （本機測試可加 --file xls路徑）"""
import sys, json, re, datetime, urllib.request
import xlrd

URL = 'https://ws.dgbas.gov.tw/001/Upload/463/relfile/10315/2729/cpispleym.xls'

def load(path):
    if path:
        return open(path, 'rb').read()
    req = urllib.request.Request(URL, headers={'User-Agent': 'Mozilla/5.0'})
    return urllib.request.urlopen(req, timeout=60).read()

def parse(data):
    sh = xlrd.open_workbook(file_contents=data).sheet_by_index(0)
    m = re.search(r'民國\s*(\d+)\s*年\s*(\d+)\s*月', str(sh.cell_value(0, 0)))
    if not m: raise SystemExit('找不到標題的年月，檔案格式可能改了')
    as_of = '%d/%02d' % (int(m.group(1)), int(m.group(2)))
    hdr = next(r for r in range(sh.nrows) if str(sh.cell_value(r, 0)).strip() == '年')
    t = {}
    for r in range(hdr + 1, sh.nrows):
        y = sh.cell_value(r, 0)
        if not isinstance(y, float): continue
        vals = []
        for c in range(1, 13):
            v = sh.cell_value(r, c)
            vals.append(float(v) if isinstance(v, float) else None)
        avg = sh.cell_value(r, 13)
        t[str(int(y))] = {'m': vals, 'avg': float(avg) if isinstance(avg, float) else None}
    if len(t) < 50 or '115' not in t and '114' not in t: raise SystemExit('資料列數不對，檔案格式可能改了')
    return {'asOf': as_of, 'unit': '以前次年(月)為100時，asOf 當月的指數', 'source': '行政院主計總處 各年月為基期之消費者物價總指數－稅務專用', 'table': t}

if __name__ == '__main__':
    args = [a for a in sys.argv[1:]]
    f = None
    if '--file' in args: i = args.index('--file'); f = args[i + 1]; del args[i:i + 2]
    out = args[0] if args else 'test/cpi-tax.json'
    j = parse(load(f))
    old = None
    try: old = json.load(open(out, encoding='utf8'))
    except Exception: pass
    if old and old.get('asOf') == j['asOf'] and old.get('table') == j['table']:
        print('沒有變動（', j['asOf'], '）'); sys.exit(0)
    j['updated'] = datetime.datetime.utcnow().strftime('%Y-%m-%d')
    json.dump(j, open(out, 'w', encoding='utf8'), ensure_ascii=False, separators=(',', ':'))
    print('已更新', out, '資料月份', j['asOf'])
