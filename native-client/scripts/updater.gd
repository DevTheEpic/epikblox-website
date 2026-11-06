extends Node
class_name EpikUpdater
signal status(text: String,received: int,total: int)
signal available(manifest: Dictionary)
signal finished(ok: bool,message: String)
const CHANNEL = "/native-preview/latest.json"
const VERSION = "0.2.1"
var busy = false
var active_request: HTTPRequest
var base_received = 0
var total_bytes = 0
static func newer(candidate: String,current: String) -> bool:
	var a = candidate.split("."); var b = current.split(".")
	if a.size()!=3 or b.size()!=3: return false
	for part in Array(a)+Array(b):
		if not str(part).is_valid_int() or int(part)<0 or int(part)>999999 or str(int(part))!=str(part): return false
	for i in 3:
		if int(a[i]) != int(b[i]): return int(a[i])>int(b[i])
	return false
static func valid_manifest(manifest: Dictionary) -> bool:
	if manifest.get("channel") != "native-preview" or not newer(str(manifest.get("version","")),"0.0.0"): return false
	if not manifest.get("components") is Array or manifest.components.size()!=2: return false
	var names: Array = []
	for component in manifest.components:
		if not component is Dictionary or component.get("name") not in ["engine.zip","client.pck"] or names.has(component.name): return false
		names.append(component.name)
		if component.name=="engine.zip" and (str(component.get("unpacked_sha256", "")).length()!=64 or not str(component.get("unpacked_sha256", "")).is_valid_hex_number(false)): return false
		if not component.get("sha256") is String or str(component.sha256).length()!=64 or not str(component.sha256).is_valid_hex_number(false): return false
		if not component.get("parts") is Array or component.parts.is_empty() or component.parts.size()>32: return false
		var component_size = 0
		for part in component.parts:
			if not part is Dictionary: return false
			var path = str(part.get("path",""))
			if not path.begins_with("/native-preview/files/") or ".." in path or "?" in path or "#" in path or "\\" in path: return false
			if str(part.get("sha256","")).length()!=64 or not str(part.sha256).is_valid_hex_number(false): return false
			var size = int(part.get("size",0))
			if size<1 or size>12*1024*1024: return false
			component_size += size
		if int(component.get("size",0)) != component_size or component_size>256*1024*1024: return false
	return true
func check() -> void:
	if busy: return
	busy = true
	status.emit("Checking for updates…",0,0)
	var http = HTTPRequest.new(); EpikAPI.configure_proxy(http); http.timeout = 20; http.body_size_limit = 65536; http.max_redirects = 0; add_child(http)
	var error = http.request(EpikAPI.SITE+CHANNEL,PackedStringArray(["User-Agent: "+EpikAPI.UA]))
	if error != OK: http.queue_free(); busy = false; status.emit("Update check could not connect. Try again later.",0,0); return
	var response = await http.request_completed; http.queue_free(); busy = false
	var manifest = JSON.parse_string(response[3].get_string_from_utf8())
	if response[0] != HTTPRequest.RESULT_SUCCESS or response[1] != 200 or not manifest is Dictionary or not valid_manifest(manifest):
		status.emit("Update check unavailable. Your installed client is unchanged.",0,0); return
	if newer(manifest.version,VERSION): available.emit(manifest)
	else: status.emit("You have the latest native client ("+VERSION+").",0,0)
func install_root() -> String:
	return OS.get_executable_path().get_base_dir().get_base_dir().get_base_dir()
func handoff() -> bool:
	if OS.has_feature("editor"): status.emit("Run the installed client to install updates.",0,0); return false
	var args = PackedStringArray(["--","--updater"])
	var pid = OS.create_process(OS.get_executable_path(),args)
	if pid<=0: status.emit("Could not open the updater. Your client is still running.",0,0); return false
	get_tree().quit()
	return true
func _process(_dt: float) -> void:
	if active_request: status.emit("Downloading update…",base_received+maxi(0,active_request.get_downloaded_bytes()),total_bytes)
func install(manifest: Dictionary) -> void:
	if busy or not valid_manifest(manifest): return
	busy = true
	var root = install_root()
	if not FileAccess.file_exists(root.path_join("install.marker")):
		busy = false; finished.emit(false,"Open updates from an installed EpikBlox client."); return
	var target = root.path_join("versions").path_join(manifest.version)
	var cache = root.path_join("cache")
	DirAccess.make_dir_recursive_absolute(target); DirAccess.make_dir_recursive_absolute(cache)
	total_bytes = 0; base_received = 0
	for component in manifest.components:
		if component.name=="engine.zip" and FileAccess.get_sha256(OS.get_executable_path())==component.unpacked_sha256: continue
		for part in component.parts:
			var cached = cache.path_join(part.sha256)
			if FileAccess.file_exists(cached) and FileAccess.get_sha256(cached)==part.sha256: continue
			total_bytes += int(part.size)
	for component in manifest.components:
		if component.name=="engine.zip" and FileAccess.get_sha256(OS.get_executable_path())==component.unpacked_sha256:
			if DirAccess.copy_absolute(OS.get_executable_path(),target.path_join("EpikbloxEngine.exe"))!=OK: _failed("Could not reuse the installed engine."); return
			continue
		var component_path = cache.path_join(component.sha256+".complete")
		if not FileAccess.file_exists(component_path) or FileAccess.get_sha256(component_path)!=component.sha256:
			for part in component.parts:
				var cached = cache.path_join(part.sha256)
				if FileAccess.file_exists(cached) and FileAccess.get_sha256(cached)==part.sha256: continue
				active_request = HTTPRequest.new(); EpikAPI.configure_proxy(active_request); active_request.timeout = 120; active_request.max_redirects = 0; active_request.body_size_limit = int(part.size); active_request.download_file = cached+".partial"; add_child(active_request)
				var started = active_request.request(EpikAPI.SITE+part.path,PackedStringArray(["User-Agent: "+EpikAPI.UA,"Accept-Encoding: identity"]))
				if started != OK: _failed("Could not start the download. Retry when connected."); return
				var response = await active_request.request_completed
				active_request.queue_free(); active_request = null
				if response[0]!=HTTPRequest.RESULT_SUCCESS or response[1]!=200 or FileAccess.get_sha256(cached+".partial")!=part.sha256:
					_failed("Download was interrupted or failed verification. Your previous version is intact."); return
				if DirAccess.rename_absolute(cached+".partial",cached)!=OK: _failed("Could not save the update. Check available disk space."); return
				base_received += int(part.size)
			status.emit("Verifying update…",base_received,total_bytes)
			var output = FileAccess.open(component_path+".partial",FileAccess.WRITE)
			if not output: _failed("Could not prepare update files."); return
			for part in component.parts:
				var input_file = FileAccess.open(cache.path_join(part.sha256),FileAccess.READ)
				if not input_file: output.close(); _failed("A cached update file is missing."); return
				while input_file.get_position()<input_file.get_length(): output.store_buffer(input_file.get_buffer(1024*1024))
				input_file.close()
			output.close()
			if FileAccess.get_sha256(component_path+".partial")!=component.sha256: _failed("Update verification failed. Your previous version is intact."); return
			if DirAccess.rename_absolute(component_path+".partial",component_path)!=OK: _failed("Could not save verified files."); return
		if component.name=="engine.zip":
			var zip = ZIPReader.new()
			if zip.open(component_path)!=OK or not zip.file_exists("EpikbloxEngine.exe"): _failed("The engine package is invalid."); return
			var bytes = zip.read_file("EpikbloxEngine.exe"); zip.close()
			var engine = FileAccess.open(target.path_join("EpikbloxEngine.exe"),FileAccess.WRITE)
			if not engine: _failed("Could not install the engine."); return
			engine.store_buffer(bytes); engine.close()
			if FileAccess.get_sha256(target.path_join("EpikbloxEngine.exe"))!=component.unpacked_sha256: _failed("Engine verification failed."); return
		elif DirAccess.copy_absolute(component_path,target.path_join("EpikbloxEngine.pck"))!=OK: _failed("Could not install game files."); return
	# Activation occurs only after both components were verified and written successfully.
	var config = ConfigFile.new(); config.set_value("client","version",manifest.version)
	if config.save(root.path_join("current.next.ini"))!=OK: _failed("Could not save the update configuration."); return
	var previous = root.path_join("current.previous.ini")
	if FileAccess.file_exists(previous): DirAccess.remove_absolute(previous)
	var current = root.path_join("current.ini")
	if FileAccess.file_exists(current) and DirAccess.rename_absolute(current,previous)!=OK: _failed("Could not activate the update."); return
	if DirAccess.rename_absolute(root.path_join("current.next.ini"),current)!=OK:
		DirAccess.rename_absolute(previous,current); _failed("Could not activate the update. Previous version restored."); return
	var pid = OS.create_process(target.path_join("EpikbloxEngine.exe"),PackedStringArray())
	if pid<=0:
		DirAccess.remove_absolute(current); DirAccess.rename_absolute(previous,current); _failed("The new client could not start. Previous version restored."); return
	busy = false; finished.emit(true,"Update installed."); get_tree().quit()
func _failed(message: String) -> void:
	if active_request: active_request.cancel_request(); active_request.queue_free(); active_request = null
	busy = false; finished.emit(false,message)
