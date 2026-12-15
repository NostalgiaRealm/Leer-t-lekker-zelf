"""Focused static checks against the recovered programs. Does not launch a player."""
from collections import Counter
import gzip
import json
from struct import pack
import unittest
import zlib

from bytecode import Decoder, dictionary
from containers import OUT, read_record
from media import load, decode_record
from pairs import describe, relocated
from project import Project, filename_reference
from titles import analyze, caption_hash
from view import preorder


class Recovery(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.allfiles = json.loads((OUT/'containers.json').read_text())
        cls.dictionaries = dictionary(cls.allfiles)

    def carrier(self, prefix):
        only, = [t for t in self.allfiles if t['sha256'].startswith(prefix)]
        return only

    def project(self, prefix):
        t = self.carrier(prefix)
        return json.loads(gzip.open(OUT/'projects'/f'{t["sha256"]}.json.gz').read())

    def check_expression(self, prefix, number, field=1001):
        t = self.carrier(prefix)
        raw, records, q = load(t)
        ids = {icon[0]:icon for icon in q['icons']}
        icon = ids[number]
        _, offset, size, index = next(f for f in icon[12] if f[0]==field)
        rid = q['pages'][number//256][1]
        record = decode_record(raw, records[rid])
        start = icon[10]+offset
        code = record[start:start+size]
        self.assertEqual(record[start-4:start],pack('<HH',field,size))
        decoder = Decoder(Project(t), self.dictionaries)
        decoder.captions = {i:row[5] or row[6] for i,row in ids.items()}
        e, ops = decoder.expression(code)
        self.assertEqual(e, q['expressions'][index])
        return e, ops, rid, start

    def test_letters(self):
        e, ops, rid, start = self.check_expression('4c4550',4430)
        self.assertEqual((rid,start,start+e['pc'],start+e['end']), (2676,0x19ba,0x19f6,0x1a3a))
        self.assertEqual(ops[4:7], [(14,24),(14,28),(32,0)])
        self.assertEqual(e['text'].splitlines()[0],'MU_Letter1 := LowerCase(SubStr(MU_CardPicked, 1, 1))')
        q = self.project('4c4550')
        flow = list(preorder({r[0]:r for r in q['icons']},4218))
        self.assertIn(4430, [i for i,depth in flow])
        self.assertNotEqual(len(flow), len(q['icons']))

    def test_paths(self):
        # The first absolute string is an optional prefix to the name pair.
        names = [b'.\\sample.a5e\0',b'sample.a5e\0']
        for original in [b'',b'R:\\Source\\lib.a5l\0']:
            data = bytes(8)+pack('<I',len(original))+original+bytes(4)
            data += b''.join(pack('<I',len(n))+n for n in names)
            self.assertEqual(filename_reference(data,'cp1252'),[n[:-1].decode() for n in names])
        for prefix, extension in [('6a810bf','.a5e'),('eb80aef','.a7l')]:
            t = self.carrier(prefix)
            p = Project(t)
            q = self.project(prefix)
            self.assertEqual(p.library_paths[1][-1].lower(),'ll01gfxl'+extension)
            self.assertEqual(p.library_paths[1],q['libraries']['1'])
            self.assertEqual(q['author_paths']['libraries']['1'],p.author_paths(36)[1])

    def test_issue_49(self):
        e,_,_,_ = self.check_expression('2b0866',8)
        self.assertEqual(e['text'],e['tokens'])
        self.assertEqual(e['text'],'IssueNumber := 49')
        a,b = self.project('2b0866'),self.project('00ff20b')
        ia,ea,ca = describe(a)
        ib,eb,cb = describe(b)
        targets = {ia[k][0]:ib[k][0] for k in ia.keys()&ib.keys() if ia[k][1]==ib[k][1]}
        counts = Counter()
        for key in ea.keys()&eb.keys():
            i,j,h = ea[key]
            k,l,other = eb[key]
            if targets.get(i)!=k:
                continue
            if h==other:
                counts['same']+=1
            elif relocated(a['expressions'][j],b['expressions'][l],targets):
                counts['relocated']+=1
        self.assertEqual((ca.total(),cb.total(),len(targets)), (8638,7731,10267))
        self.assertEqual(counts, {'same':5921,'relocated':1740})

    def test_nl16_anomaly(self):
        e, ops, rid, start = self.check_expression('cf0d2fe',2257)
        other, good, _, _ = self.check_expression('cf0d2fe',2251)
        self.assertEqual((rid,start,start+e['pc']+13*4),(298,0x2d82,0x2e06))
        self.assertEqual(e['style'],'stack')
        self.assertEqual([(i,x,y) for i,(x,y) in enumerate(zip(ops,good,strict=True)) if x!=y],
                         [(13,(1,0),(12,35))])
        self.assertIn('AUDIOPLAY := ((AUDIOPATH ^ AUDIOFILE) ^ AUDIOTYPE)',other['text'])

    def test_title_hashes(self):
        self.assertEqual(caption_hash(b'mask','cp1252'),9095)
        self.assertEqual(caption_hash('ΑΙΑΣ'.encode('cp1253'),'cp1253'),63026)
        for prefix in ['4c4550','59dd284','8d10a91']:
            self.assertEqual(analyze(self.carrier(prefix))['mismatches'],[])
        partial=analyze(self.carrier('633df39'))
        self.assertEqual(partial['stale_title_candidates'],[[7,34719,8]])
        self.assertTrue(partial['matched_stored_prefix'])
        long=analyze(self.carrier('1e55da5'))
        self.assertEqual(long['stream_size'],6477)
        self.assertEqual(long['overlaps'],list(range(3706,3711)))

    def test_strict_record_inflation(self):
        payload = b'Authorware'*32
        compressed = zlib.compress(payload)
        n = len(compressed)
        self.assertEqual(read_record(compressed,(1,36,0,n,len(payload),1)), payload)
        for data, length in [(compressed[:-1],len(payload)),(compressed+b'\0',len(payload)),
                             (compressed,len(payload)-1)]:
            with self.assertRaises((ValueError,zlib.error)):
                read_record(data,(1,36,0,len(data),length,1))

    def test_controls(self):
        for prefix,index,expected in [('05e2925',566,'next repeat'),
                                      ('6241720',687,'repeat with T46_temp[1] := 1 to 8'),
                                      ('17cd142',593,'while (T45_Random <> 0)'),
                                      ('5b524fc',869,'S52_CharNumber')]:
            q = self.project(prefix)
            e = q['expressions'][index]
            self.assertEqual(e['style'],'expression')
            self.assertIn(expected,e['text'])
            self.assertEqual(Decoder(Project(self.carrier(prefix)),self.dictionaries)
                             .expression(bytes.fromhex(e['code']))[0]['style'],'expression')


if __name__=='__main__':
    unittest.main()
