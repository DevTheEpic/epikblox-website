extends Node
class_name EpikConnection
signal message(data: Dictionary)
signal disconnected(reason: String)
var socket: WebSocketPeer
var join_token = ""
var joined = false
var welcomed = false
var active = false
var connect_elapsed = 0.0
var revision = 0
var sequence = 0
var pending: Array = []
var send_frames: Array = []
var relay = false
var relay_busy = false
var relay_id = ""
var relay_sequence = 0
var relay_queue: Array = []
var relay_packet: Dictionary = {}
var relay_retry = 0
var relay_next = 0
var serial = 0
var request_node: HTTPRequest

func connect_game(server: String, token: String) -> Error:
	close()
	if not server.begins_with("wss://"): return ERR_INVALID_PARAMETER
	socket = WebSocketPeer.new()
	socket.inbound_buffer_size = 8 * 1024 * 1024
	socket.max_queued_packets = 128
	socket.handshake_headers = PackedStringArray(["Origin: " + EpikAPI.SITE,"User-Agent: " + EpikAPI.UA])
	socket.heartbeat_interval = 15.0
	join_token = token
	active = true
	connect_elapsed = 0.0
	return socket.connect_to_url(server)

func _process(dt: float) -> void:
	if not active: return
	if relay:
		if not relay_busy and Time.get_ticks_msec()>=relay_next: _poll_relay()
		return
	if socket == null: return
	socket.poll()
	connect_elapsed += dt
	var state = socket.get_ready_state()
	if state == WebSocketPeer.STATE_OPEN:
		if not joined:
			joined = true
			send({"type":"join","version":13,"token":join_token})
		var count = 0
		while socket.get_available_packet_count() > 0 and count < 64:
			count += 1
			var data = JSON.parse_string(socket.get_packet().get_string_from_utf8())
			if data is Dictionary:
				if data.get("type") == "welcome": welcomed = true; join_token = ""
				message.emit(data)
	if not welcomed and connect_elapsed > 7.0 and not join_token.is_empty():
		_start_relay()
		return
	if not welcomed and connect_elapsed > 45.0:
		close()
		disconnected.emit("The game did not respond. Retry joining.")
	elif state == WebSocketPeer.STATE_CLOSED:
		var reason = socket.get_close_reason()
		if not welcomed and not join_token.is_empty() and socket.get_close_code() not in [4001,4002,4003,4004,1008]:
			_start_relay()
			return
		close()
		disconnected.emit(reason if not reason.is_empty() else "Connection interrupted. Rejoin to reconnect.")

func send(data: Dictionary) -> void:
	if active and relay:
		relay_queue.append(JSON.stringify(data))
		return
	if active and socket != null and socket.get_ready_state() == WebSocketPeer.STATE_OPEN:
		socket.send_text(JSON.stringify(data))

func input_frame(x: float,z: float,jump: bool,yaw: float) -> Dictionary:
	sequence += 1
	var frame = {"n":sequence,"x":x,"z":z,"j":jump,"lookYaw":yaw}
	pending.append(frame)
	send_frames.append(frame)
	if send_frames.size() >= 3:
		send({"type":"input","revision":revision,"frames":send_frames})
		send_frames = []
	if pending.size() > 240:
		close()
		disconnected.emit("Connection is too slow. Rejoin to resynchronize.")
	return frame

func acknowledge(data: Dictionary) -> bool:
	var changed = int(data.get("revision",0)) != revision
	if changed:
		revision = int(data.revision)
		pending.clear()
		send_frames.clear()
	var ack = int(data.get("ack",0))
	pending = pending.filter(func(f): return int(f.n) > ack)
	return changed

func close() -> void:
	active = false
	serial += 1
	if request_node: request_node.cancel_request(); request_node.queue_free(); request_node = null
	relay = false; relay_busy = false; relay_id = ""; relay_sequence = 0; relay_queue.clear(); relay_packet.clear(); relay_retry = 0; relay_next = 0
	if socket != null: socket.close(1000,"Leaving game")
	socket = null
	joined = false
	welcomed = false
	join_token = ""
	pending.clear()
	send_frames.clear()
	sequence = 0
	revision = 0

func _start_relay() -> void:
	if socket: socket.close(); socket = null
	relay = true
	relay_busy = false
	relay_packet = {"join":{"type":"join","version":13,"token":join_token}}
	relay_next = 0
func _poll_relay() -> void:
	relay_busy = true
	var run = serial
	if relay_packet.is_empty():
		var outgoing: Array = []
		var bytes = 0
		while not relay_queue.is_empty() and outgoing.size()<24 and bytes+str(relay_queue[0]).length()<28000:
			var entry = relay_queue.pop_front(); outgoing.append(entry); bytes += str(entry).length()
		relay_sequence += 1
		relay_packet = {"session":relay_id,"sequence":relay_sequence,"messages":outgoing}
	request_node = HTTPRequest.new(); EpikAPI.configure_proxy(request_node); request_node.timeout = 15; request_node.max_redirects = 0; request_node.body_size_limit = 8*1024*1024; add_child(request_node)
	var headers = PackedStringArray(["Content-Type: application/json","Origin: "+EpikAPI.SITE,"User-Agent: "+EpikAPI.UA])
	if not relay_id.is_empty(): headers.append("Authorization: Bearer "+relay_id)
	var error = request_node.request(EpikAPI.SITE+"/api/game-transport",headers,HTTPClient.METHOD_POST,JSON.stringify(relay_packet))
	if error!=OK: _relay_failed(); return
	var response = await request_node.request_completed
	if run!=serial: return
	request_node.queue_free(); request_node = null
	var result = JSON.parse_string(response[3].get_string_from_utf8())
	if response[0]!=HTTPRequest.RESULT_SUCCESS or response[1]>=500: _relay_failed(); return
	if response[1]!=200 or not result is Dictionary:
		close(); disconnected.emit("The game session expired or was rejected. Rejoin to reconnect."); return
	if result.has("id"): relay_id = str(result.id); join_token = ""
	relay_packet.clear(); relay_retry = 0
	for item in result.get("messages",[]):
		var data = JSON.parse_string(item) if item is String else item
		if data is Dictionary:
			if data.get("type")=="welcome": welcomed = true
			message.emit(data)
	if result.get("closed",false): close(); disconnected.emit(str(result.get("reason","The game server closed the connection."))); return
	relay_busy = false
	relay_next = Time.get_ticks_msec()+(75 if relay_queue.is_empty() else 0)
func _relay_failed() -> void:
	if request_node: request_node.queue_free(); request_node = null
	relay_retry += 1; relay_busy = false
	if relay_retry>3: close(); disconnected.emit("The connection was interrupted. Rejoin to reconnect.")
	else: relay_next = Time.get_ticks_msec()+relay_retry*300
