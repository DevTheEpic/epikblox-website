import io
import hashlib
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase,main
from xml.etree import ElementTree as ET
from zipfile import ZipFile
from classic_update import NAME,stage,install
from classic_match import route,map_place,Room
from classic_binary import reject_terrain,TerrainPlaceError

class WindowsDelivery(TestCase):
    def release(self,files):
        return json.dumps({"product":"Epikblox64","build":2,"files":list(files)}).encode()
    def feed(self,files):
        data=io.BytesIO()
        with ZipFile(data,"w") as z:
            for path,v in files.items():z.writestr(path,v)
            z.writestr(NAME,self.release(files))
        payload=data.getvalue();digest=hashlib.sha256(payload).hexdigest()
        return {"windowsBuild":2,"filename":"Epikblox64.zip","size":len(payload),"sha256":digest,
                "parts":[{"path":f"/download/bundles/{digest}/part-000.bin","size":len(payload),"sha256":digest}]},payload
    def test_actual_upgrade_leaves_user_places(self):
        with TemporaryDirectory() as tmp:
            root=Path(tmp);(root/NAME).write_text(json.dumps({"product":"Epikblox64","build":1,"files":["EPIKBLOX Player.exe","Old.txt"]}))
            (root/"EPIKBLOX Player.exe").write_bytes(b"old");(root/"Old.txt").write_text("old");(root/"My game.epik").write_bytes(b"personal")
            feed,data=self.feed({"EPIKBLOX Player.exe":b"new","EpikbloxUpdater.dll":b"dll"})
            staged=stage(root,feed,lambda _:io.BytesIO(data));install(root,staged)
            self.assertEqual((root/"EPIKBLOX Player.exe").read_bytes(),b"new");self.assertFalse((root/"Old.txt").exists());self.assertEqual((root/"My game.epik").read_bytes(),b"personal")
            self.assertIsNone(stage(root,feed,lambda _:self.fail("already current")))
    def test_update_rejects_damage_and_traversal(self):
        with TemporaryDirectory() as tmp:
            root=Path(tmp);(root/NAME).write_text('{"product":"Epikblox64","build":1,"files":[]}')
            feed,data=self.feed({"EPIKBLOX Studio.exe":b"ok"})
            with self.assertRaises(ValueError):stage(root,feed,lambda _:io.BytesIO(data[:-1]+b"!"))
            feed,data=self.feed({"../escaped.txt":b"bad"})
            with self.assertRaises(ValueError):stage(root,feed,lambda _:io.BytesIO(data))
            self.assertEqual(list(root.iterdir()),[root/NAME])
    def test_terrain_in_place_files_and_published_games(self):
        work=ET.fromstring('<epikblox><Item class="Workspace"><Item class="Part"><Properties><string name="Name">Terrain</string></Properties></Item></Item></epikblox>')
        reject_terrain(work)
        with TemporaryDirectory() as tmp:
            p=Path(tmp)/"remote.epik";self.assertTrue(map_place({"terrain":{"version":1}},[],p))
            with self.assertRaises(TerrainPlaceError):reject_terrain(ET.parse(p).getroot())
            self.assertFalse(map_place({"parts":[],"spawns":[[0,1,0]]},[2,4],p));reject_terrain(ET.parse(p).getroot())
    def test_join_does_not_replay_old_jumps_or_blasts(self):
        room=Room("crossroads",[])
        player={"id":"a","name":"A","p":[0,.1,0],"revision":4,"nameColor":"#ff9898"}
        room.consume({"type":"welcome","id":"a","version":13,"gameId":"crossroads","players":[player]})
        room.consume({"type":"combat","op":"explosion","event":1,"p":[0,0,0],"radius":12})
        room.consume({"type":"world","players":[dict(player,p=[4,.1,2])]})
        room.command("READY")
        self.assertFalse(any(x.startswith("BOOM") for x in room.lines))
        self.assertEqual(sum(x.startswith("SELF") for x in room.lines),1)
        self.assertTrue(any(x.startswith("SELF 4 0.1 2 ") and x.split()[6]=="1" for x in room.lines))
        room.consume({"type":"combat","op":"explosion","event":2,"p":[4,1,2],"radius":12})
        room.consume({"type":"combat","op":"explosion","event":2,"p":[4,1,2],"radius":12})
        self.assertEqual(room.lines.count("BOOM 4 1 2 12.0"),1)
        room.consume({"type":"chat","id":"a","name":"A","text":"Hi"})
        self.assertIn(f"CHAT 41 4869 {int('ff9898',16)}",room.lines)
    def test_routes_and_real_online_scores(self):
        self.assertEqual(route("https://epikblox-website.justusguy421.workers.dev/play/test/")[0],"crossroads")
        self.assertEqual(route("https://epikblox-website.onrender.com/new/play/community/123/a-game/")[0],"community:123")
        with self.assertRaises(ValueError):route("https://unrelated.example/play/test")
        r=Room("crossroads",[]);r.consume({"type":"welcome","id":"a","version":13,"gameId":"crossroads","players":[{"id":"a","name":"One","p":[0,4,2],"kos":5,"wipeouts":2},{"id":"b","name":"Two","p":[0,4,1]}],"world":{"epoch":1}})
        self.assertIn("ROW 4f6e65 5 2 14869218",r.lines);self.assertTrue(any(v.startswith("OTHER ") for v in r.lines))
        r.consume({"type":"leave","id":"b"});self.assertNotIn("b",r.players)
        r.command("RESET");r.command("EQUIP 2");self.assertEqual([v["op"] for v in r.outgoing()],["reset","equip"])
if __name__=="__main__":main()
