"""Regression tests for place identity, orientation and optimistic website saves."""
import copy
import json
import os
from pathlib import Path
import tempfile
import unittest
from xml.etree import ElementTree as ET
from classic_cloud import save_place
from classic_place import import_world, export_world
from classic_skin import mesh_uv

class PlaceTests(unittest.TestCase):
    def setUp(self):
        self.world={"version":1,"spawn":[1,.55,3],"starterTools":[1,7],"lighting":{"clockTime":14},
            "models":[{"id":"kit","name":"Kit","kind":"Folder"}],
            "parts":[{"id":"brick-a","name":"Part","parent":"kit","shape":1,"p":[12,3,7],"s":[2,4,6],
                      "q":[0,.7071067812,0,.7071067812],"color":"#f09d27","surface":"studs","locked":False,
                      "roughness":.62,"solid":False,"anchored":False,"alpha":.6}]}
    def test_preserve(self):
        copy_world=export_world(import_world(self.world),self.world)
        self.assertEqual(copy_world,self.world)
    def test_edit_position_while_preserving_modern_properties(self):
        tree=ET.fromstring(import_world(self.world))
        tree.find(".//Item[@class='Part']/Properties/CoordinateFrame/X").text="19"
        result=export_world(ET.tostring(tree),self.world)
        self.assertEqual(result["parts"][0]["p"],[19,3,7])
        self.assertEqual(result["parts"][0]["roughness"],.62)
    def test_conflict_keeps_original_state(self):
        class Conflict:
            def request(inner,method,path,body):
                self.assertEqual(method,"PUT");self.assertEqual(body["revision"],12)
                self.assertIn("/v4/games/",path)
                raise ValueError("revision conflict")
        state={"id":"4d8a7ece-398c-4f3a-830f-a7b455af12a1","name":"My place","world":self.world,"revision":12}
        with tempfile.TemporaryDirectory() as tmp:
            file=Path(tmp)/"map.rbxl";file.write_bytes(import_world(self.world))
            changes=[]
            with self.assertRaisesRegex(ValueError,"revision conflict"):save_place(Conflict(),state,file,"My place",False,changes.append)
            self.assertFalse(changes);self.assertEqual(state["revision"],12)
    def test_invalid_cloud_identity_cannot_issue_request(self):
        with self.assertRaisesRegex(ValueError,"Invalid website place ID"):
            save_place(None,{"id":"../other","world":{},"revision":1},None,"Place",True,None)

    def test_unrepresentable_service_child_cannot_be_lost(self):
        tree=ET.fromstring(import_world(self.world))
        pack=ET.SubElement(tree,"Item",{"class":"StarterPack"})
        ET.SubElement(pack,"Item",{"class":"Tool"})
        with self.assertRaisesRegex(ValueError,"StarterPack"):
            export_world(ET.tostring(tree),self.world)

    def test_create_retry_and_publish(self):
        calls=[];changes=[]
        class API:
            def request(inner,method,path,body):
                calls.append((method,path,body))
                return {"id":"a82468ae-cc0e-403a-b0db-05f6a685aed0","revision":1} if len(calls)==1 else {"revision":len(calls)}
        with tempfile.TemporaryDirectory() as tmp:
            file=Path(tmp)/"map.rbxl";file.write_bytes(import_world(self.world))
            state=save_place(API(),None,file,"Place",False,changes.append)
            self.assertEqual([c[0] for c in calls],["POST","PUT"])
            self.assertEqual(state["revision"],2)
            save_place(API(),state,file,"Place",True,changes.append)
            self.assertEqual(calls[-1][2]["revision"],2)
            self.assertTrue(calls[-1][2]["thumbnail"].startswith("data:image/png;base64,"))
    def test_load_and_save_large_website_place(self):
        root=Path(os.environ.get("EPIKBLOX_SOURCE",Path(__file__).resolve().parents[2]))
        fixture=root/"native-rust/test-fixtures/avatar-freeze/epik-build-test-place7-r1250.json"
        if not fixture.is_file():self.skipTest("website fixture is outside this checkout")
        world=json.loads(fixture.read_bytes());out=export_world(import_world(world),world)
        self.assertEqual([p["id"] for p in out["parts"]],[p["id"] for p in world["parts"]])
        self.assertEqual(len(out["parts"]),len(world["parts"]))
    def test_studio_texture_v_is_inverted_by_filemesh(self):
        top=1-mesh_uv(0,(.5,1,.9))[1];bottom=1-mesh_uv(0,(.5,0,.9))[1]
        self.assertLess(top,bottom)
class ConnectionTests(unittest.TestCase):
    def test_all_three_ids_and_both_live_challenges_are_required(self):
        from classic_connection import connected, ORIGIN, UPDATE_ID
        from urllib.parse import parse_qs
        calls=[]
        def reply(origin,query):
            params=parse_qs(query);calls.append(origin)
            return {"updateId":UPDATE_ID,"appUpdateId":UPDATE_ID,"nonce":params["nonce"][0],"compatible":True,"role":"website" if origin==ORIGIN else "server"}
        self.assertTrue(connected(reply));self.assertEqual(len(calls),2)
        for key,value in (("nonce","old"),("appUpdateId","old"),("updateId","old"),("compatible",False)):
            self.assertFalse(connected(lambda origin,query:{**reply(origin,query),key:value}))
        self.assertFalse(connected(lambda origin,query:reply(origin,query) if origin==ORIGIN else {}))

    def test_explicit_starter_tools_survive_a_cloud_round_trip(self):
        world={"version":1,"spawn":[0,1,0],"parts":[],"starterTools":[5,2,7]}
        self.assertEqual(export_world(import_world(world),world)["starterTools"],[5,2,7])

if __name__=="__main__":unittest.main()
