extends Node
class_name EpikInstance
signal launch_requested(value: String)
var server = TCPServer.new()
var token = ""
var peers: Array = []
var own_path = "user://native-instance.json"
func start(arguments: PackedStringArray) -> bool:
	var port = 48000 + absi(ProjectSettings.globalize_path("user://").hash())%1000
	var uri = ""
	for argument in arguments:
		if not EpikLaunch.parse(argument).is_empty(): uri = argument; break
	var error = server.listen(port,"127.0.0.1")
	if error==OK:
		token = Crypto.new().generate_random_bytes(24).hex_encode()
		var file = FileAccess.open(own_path,FileAccess.WRITE)
		if file: file.store_string(JSON.stringify({"port":port,"token":token})); file.close()
		return true
	var info = JSON.parse_string(FileAccess.get_file_as_string(own_path)) if FileAccess.file_exists(own_path) else null
	if not info is Dictionary or int(info.get("port",0))!=port: return true
	var peer = StreamPeerTCP.new()
	if peer.connect_to_host("127.0.0.1",port)!=OK: return true
	for i in 50:
		peer.poll()
		if peer.get_status()==StreamPeerTCP.STATUS_CONNECTED: break
		await get_tree().create_timer(0.02).timeout
	if peer.get_status()!=StreamPeerTCP.STATUS_CONNECTED: return true
	peer.put_data((JSON.stringify({"token":info.token,"uri":uri})+"\n").to_utf8_buffer())
	for i in 50:
		peer.poll()
		if peer.get_available_bytes()>0:
			var response = peer.get_utf8_string(peer.get_available_bytes()); peer.disconnect_from_host()
			return response!="OK"
		await get_tree().create_timer(0.02).timeout
	peer.disconnect_from_host(); return true
func _process(_dt: float) -> void:
	while server.is_connection_available():
		var peer = server.take_connection()
		if peers.size()>=8: peer.disconnect_from_host()
		else: peers.append({"peer":peer,"data":"","until":Time.get_ticks_msec()+2000})
	for item in peers.duplicate():
		var peer: StreamPeerTCP = item.peer; peer.poll()
		if peer.get_available_bytes()>1024: peer.disconnect_from_host()
		elif peer.get_available_bytes()>0: item.data += peer.get_utf8_string(peer.get_available_bytes())
		if "\n" in item.data and item.data.length()<=1024:
			var packet = JSON.parse_string(item.data)
			if packet is Dictionary and packet.get("token")==token and (packet.get("uri")=="" or not EpikLaunch.parse(str(packet.get("uri",""))).is_empty()):
				peer.put_data("OK".to_utf8_buffer()); launch_requested.emit(packet.uri)
			peer.disconnect_from_host()
		if peer.get_status()!=StreamPeerTCP.STATUS_CONNECTED or Time.get_ticks_msec()>item.until or item.data.length()>1024: peer.disconnect_from_host(); peers.erase(item)
func _exit_tree() -> void:
	server.stop()
	if not token.is_empty() and FileAccess.file_exists(own_path):
		var info = JSON.parse_string(FileAccess.get_file_as_string(own_path))
		if info is Dictionary and info.get("token")==token: DirAccess.remove_absolute(ProjectSettings.globalize_path(own_path))
