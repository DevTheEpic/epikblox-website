extends Node
class_name EpikPresence
var enabled = true
var activity: Dictionary = {}
var bridge_pid = -1
var activity_path: String
var config = ConfigFile.new()
func _ready() -> void:
	if "--updater" in OS.get_cmdline_user_args(): return
	config.load("user://preferences.cfg"); enabled = config.get_value("discord","enabled",true)
	activity_path = ProjectSettings.globalize_path("user://discord-"+str(OS.get_process_id())+".json")
	set_activity("Browsing games")
	_start_bridge()
func _start_bridge() -> void:
	if OS.get_name()!="Windows" or not enabled or bridge_pid>0: return
	var bytes = FileAccess.get_file_as_bytes("res://assets/bin/presence.bin")
	if bytes.is_empty(): return
	var hash = HashingContext.new(); hash.start(HashingContext.HASH_SHA256); hash.update(bytes); var digest = hash.finish().hex_encode()
	var target = ProjectSettings.globalize_path("user://presence-"+digest+".exe")
	if not FileAccess.file_exists(target) or FileAccess.get_sha256(target)!=digest:
		var file = FileAccess.open(target+".tmp",FileAccess.WRITE)
		if not file: return
		file.store_buffer(bytes); file.close()
		if DirAccess.rename_absolute(target+".tmp",target)!=OK: return
	bridge_pid = OS.create_process(target,PackedStringArray([str(OS.get_process_id()),activity_path]),false)
func set_enabled(value: bool) -> void:
	enabled = value; config.set_value("discord","enabled",value); config.save("user://preferences.cfg"); _write(); _start_bridge()
func set_activity(details: String,state: String = "",url: String = "") -> void:
	activity = {"type":0,"details":details.left(128),"timestamps":{"start":int(Time.get_unix_time_from_system())}}
	if not state.is_empty(): activity.state = state.left(128)
	if url.begins_with("/games/"): activity.buttons = [{"label":"View game","url":EpikAPI.SITE+url}]
	_write()
func _write() -> void:
	if activity_path.is_empty(): return
	var file = FileAccess.open(activity_path+".tmp",FileAccess.WRITE)
	if not file: return
	file.store_string(JSON.stringify(activity) if enabled else "null"); file.close()
	DirAccess.rename_absolute(activity_path+".tmp",activity_path)
func status_text() -> String:
	if not enabled: return "Disabled"
	if OS.get_name()!="Windows": return "Discord presence is available in the Windows client."
	if FileAccess.file_exists(activity_path+".status"): return FileAccess.get_file_as_string(activity_path+".status").left(120)
	return "Waiting for Discord desktop"
func _exit_tree() -> void:
	enabled = false; _write()
