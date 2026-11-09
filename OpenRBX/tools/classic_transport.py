"""Realtime rooms with the existing HTTPS transport as a fallback for blocked upgrades."""
import http.client
import json
import queue
import re
import socket
import threading
import time
from urllib.parse import urlsplit
import websocket

class RoomConnection:
    def __init__(self, url, origin, join, http):
        self.events=queue.Queue(maxsize=512)
        self.actions=queue.Queue(maxsize=256)
        self.stop=threading.Event()
        self.http=http
        self.ws=None
        self.session=""
        self.join=join
        self.error=None
        try:
            self.ws=websocket.create_connection(url,origin=origin,timeout=4,redirect_limit=0,
                sockopt=((socket.IPPROTO_TCP,socket.TCP_NODELAY,1),))
        except (OSError,websocket.WebSocketException):
            pass
        if self.ws:
            self.ws.settimeout(65)
            try:self.ws.send(json.dumps(join,separators=(",",":")))
            except Exception:
                self.ws.close();raise
        self.worker=threading.Thread(target=self._run,daemon=True)
        self.worker.start()

    def _post(self,body):
        for attempt in range(3):
            try:return self.http.request("POST","/api/game-transport",body,self.session)
            except (OSError,http.client.HTTPException):
                if attempt==2:raise
                self.stop.wait(.08*(attempt+1))

    def _run(self):
        try:
            if self.ws:
                while not self.stop.is_set():
                    raw=self.ws.recv()
                    if not raw:raise ConnectionError("The game connection closed.")
                    if len(raw)>12*1024*1024:raise ValueError("Game update too large.")
                    self.events.put_nowait(json.loads(raw))
            else:
                seq=0;body={"join":self.join}
                while not self.stop.is_set():
                    reply=self._post(body)
                    if not self.session:
                        self.session=reply.get("id","")
                        if not re.fullmatch(r"[A-Za-z0-9_-]{43}",self.session):raise ValueError("Invalid game session.")
                    for event in reply.get("messages",[]):
                        self.events.put_nowait(json.loads(event) if isinstance(event,str) else event)
                    if reply.get("closed"):raise ConnectionError("The game server closed the session.")
                    messages=[]
                    try:messages.append(self.actions.get(timeout=.025))
                    except queue.Empty:pass
                    while len(messages)<32:
                        try:messages.append(self.actions.get_nowait())
                        except queue.Empty:break
                    seq+=1;body={"session":self.session,"sequence":seq,"messages":messages}
        except Exception as exc:
            if not self.stop.is_set():self.error=exc
        finally:
            if self.session:
                try:self.http.request("POST","/api/game-transport",{"session":self.session,"close":True},self.session)
                except (OSError,ValueError,http.client.HTTPException):pass
            self.http.close()

    def send(self,messages):
        for m in messages:
            data=json.dumps(m,separators=(",",":"))
            if self.ws:self.ws.send(data)
            else:self.actions.put_nowait(data)

    def receive(self):
        if self.error:raise ConnectionError("The game connection was interrupted.") from self.error
        while True:
            try:yield self.events.get_nowait()
            except queue.Empty:return

    def close(self):
        self.stop.set()
        if self.ws:
            try:self.ws.close(status=1000,reason=b"Leave game",timeout=.5)
            except (OSError,websocket.WebSocketException):pass
        self.worker.join(timeout=3)
