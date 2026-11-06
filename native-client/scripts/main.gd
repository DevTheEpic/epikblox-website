extends Node
var api: EpikAPI
var connection: EpikConnection
var updater: EpikUpdater
var ui: CanvasLayer
var root: Control
var content: VBoxContainer
var status_label: RichTextLabel
var progress_bar: ProgressBar
var world: EpikWorld
var player: EpikPlayer
var players: Dictionary = {}
var local_id = ""
var selected: Dictionary = {}
var catalog: Array = []
var generation = 0
var equip_sequence = 0
var chat: LineEdit
var chat_log: RichTextLabel
var underwater_tint: ColorRect
var update_status: RichTextLabel
var update_mode = false
var health_label: Label
var reconnect_button: Button
var busy = false
var presence: EpikPresence
var instance: EpikInstance
var leaderboard: EpikLeaderboard
var roster: Dictionary = {}
var pending_launch: Dictionary = {}
var light_theme = false
var remote_targets: Dictionary = {}
const OFFICIAL = [
	{"gameId":"crossroads","name":"Crossroads","creator":"EpikBlox","description":"Explore the classic crossroads, build, and battle.","url":"/games/crossroads"},
	{"gameId":"terrian-test","name":"Terrian Test","creator":"EpikBlox","description":"Terrain, water, and the shared EpikBlox materials.","url":"/games/terrian-test"},
	{"gameId":"doomspire","name":"Doomspire","creator":"EpikBlox","url":"/games/doomspire"},
	{"gameId":"fencing","name":"Fencing","creator":"EpikBlox","url":"/games/fencing"},
	{"gameId":"midnight-sword-fight","name":"Midnight Sword Fight","creator":"EpikBlox","url":"/games/midnight-sword-fight"},
	{"gameId":"moon-falling","name":"Moon Falling","creator":"EpikBlox","url":"/games/moon-falling"},
	{"gameId":"speeding-wall","name":"Speeding Wall","creator":"EpikBlox","url":"/games/speeding-wall"},
	{"gameId":"teapots-of-doom","name":"Teapots of Doom","creator":"EpikBlox","url":"/games/teapots-of-doom"}
]
func _ready() -> void:
	update_mode = "--updater" in OS.get_cmdline_user_args()
	if not update_mode and not OS.has_feature("editor"):
		instance = EpikInstance.new(); add_child(instance)
		if not await instance.start(OS.get_cmdline_user_args()): get_tree().quit(); return
		instance.launch_requested.connect(_launch)
	presence = EpikPresence.new(); add_child(presence)
	light_theme = presence.config.get_value("appearance","light",false)
	api = EpikAPI.new(); add_child(api)
	connection = EpikConnection.new(); add_child(connection)
	connection.message.connect(_message); connection.disconnected.connect(_disconnected)
	updater = EpikUpdater.new(); add_child(updater)
	updater.status.connect(_update_status)
	updater.available.connect(func(manifest):
		if update_mode: updater.install(manifest)
		elif not busy: updater.handoff())
	updater.finished.connect(func(ok,message):
		if not ok: status_label.text = message; _button("Retry update",func(): updater.check(),content); _button("Close",func(): get_tree().quit(),content))
	ui = CanvasLayer.new(); add_child(ui)
	root = Control.new(); root.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT); root.theme = _theme(); ui.add_child(root)
	update_mode = "--updater" in OS.get_cmdline_user_args()
	if update_mode:
		_page("Updating EpikBlox","Your game is closed while this window installs the update.")
		progress_bar = ProgressBar.new(); progress_bar.show_percentage = false; content.add_child(progress_bar)
		status_label = _label("Checking the native release…",20)
		updater.check(); return
	if "--lab" in OS.get_cmdline_user_args():
		_load_lab(); return
	_catalog()
	for argument in OS.get_cmdline_user_args():
		if not EpikLaunch.parse(argument).is_empty(): _launch(argument); break
	var timer = Timer.new(); timer.wait_time = 900; timer.autostart = true; timer.timeout.connect(func(): if not busy: updater.check()); add_child(timer)
	updater.check()
func _theme() -> Theme:
	var theme = Theme.new(); theme.default_font = load("res://assets/fonts/Regular.ttf"); theme.default_font_size = 20
	theme.set_color("font_color","Label",Color("202020") if light_theme else Color("f5f5f5")); theme.set_color("default_color","RichTextLabel",Color("f5f5f5"))
	for style in ["normal","hover","pressed","disabled","focus"]:
		var box = StyleBoxFlat.new(); box.bg_color = Color("ffffff") if style in ["normal","hover"] else Color("cccccc") if style=="pressed" else Color("333333")
		box.corner_radius_top_left = 6; box.corner_radius_top_right = 6; box.corner_radius_bottom_left = 6; box.corner_radius_bottom_right = 6
		box.content_margin_left = 18; box.content_margin_right = 18; box.content_margin_top = 11; box.content_margin_bottom = 11
		theme.set_stylebox(style,"Button",box)
		theme.set_color("font_"+("color" if style=="normal" else style+"_color"),"Button",Color("111111"))
	var field = StyleBoxFlat.new(); field.bg_color = Color("181818"); field.border_color = Color("555555"); field.set_border_width_all(1); field.content_margin_left = 12; field.content_margin_top = 12; field.content_margin_bottom = 12
	theme.set_stylebox("normal","LineEdit",field); theme.set_color("font_color","LineEdit",Color.WHITE)
	return theme
func _clear() -> void:
	for child in root.get_children(): root.remove_child(child); child.queue_free()
	content = null; status_label = null; progress_bar = null; update_status = null; chat = null; health_label = null; leaderboard = null; underwater_tint = null; reconnect_button = null
func _page(title: String,subtitle: String = "") -> void:
	_clear(); root.theme = _theme(); root.mouse_filter = Control.MOUSE_FILTER_STOP
	var bg = ColorRect.new(); bg.color = Color("f3f3f3") if light_theme else Color("080808"); bg.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT); root.add_child(bg)
	var margin = MarginContainer.new(); margin.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	for edge in ["left","right","top","bottom"]: margin.add_theme_constant_override("margin_"+edge,36)
	root.add_child(margin)
	var scroll = ScrollContainer.new(); scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED; scroll.vertical_scroll_mode = ScrollContainer.SCROLL_MODE_SHOW_NEVER; margin.add_child(scroll)
	content = VBoxContainer.new(); content.size_flags_horizontal = Control.SIZE_EXPAND_FILL; content.add_theme_constant_override("separation",16); scroll.add_child(content)
	var header = HBoxContainer.new(); content.add_child(header)
	var brand = Label.new(); brand.text = "EPIKBLOX"; brand.add_theme_font_override("font",load("res://assets/fonts/Bold.ttf")); brand.add_theme_font_size_override("font_size",30); brand.custom_minimum_size.x = 180; header.add_child(brand)
	if not update_mode:
		var search = EpikSearch.new(); search.api = api; search.game_selected.connect(_detail); search.player_selected.connect(_profile); header.add_child(search)
		_button("Games",_catalog,header); _button("Settings",_settings,header)
		_button("Dark" if light_theme else "Light",func():
			light_theme = not light_theme; presence.config.set_value("appearance","light",light_theme); presence.config.save("user://preferences.cfg"); _settings(),header)
	_label(title,40)
	if not subtitle.is_empty(): _label(subtitle,20,Color("b0b0b0"))
func _label(text_value: String,size_value: int = 20,color: Color = Color.WHITE,parent: Node = null) -> RichTextLabel:
	var label = RichTextLabel.new(); label.text = text_value; label.fit_content = true; label.scroll_active = false; label.selection_enabled = true; label.context_menu_enabled = false; label.bbcode_enabled = false
	label.size_flags_horizontal = Control.SIZE_EXPAND_FILL; label.add_theme_font_size_override("normal_font_size",size_value)
	label.add_theme_color_override("default_color",Color("222222") if light_theme else color)
	(parent if parent else content).add_child(label); return label
func _button(text_value: String,callback: Callable,parent: Node = null) -> Button:
	var button = Button.new(); button.text = text_value; button.focus_mode = Control.FOCUS_NONE; button.pressed.connect(callback); (parent if parent else content).add_child(button); return button
func _catalog() -> void:
	_leave()
	_page("Discover","Your games and account, in the native EpikBlox client.")
	var actions = HBoxContainer.new(); content.add_child(actions)
	_button("Private gameplay test",_load_lab,actions)

	catalog = OFFICIAL.duplicate(true)
	var list = VBoxContainer.new(); list.add_theme_constant_override("separation",10); content.add_child(list)
	_render_games(list,OFFICIAL)
	var message = _label("Loading community games…",18,Color("b0b0b0"))
	var response = await api.call_api("/api/community-games")
	if not is_instance_valid(list) or not list.is_inside_tree(): return
	if response.get("ok",false):
		var games: Array = response.get("games",[]); catalog.append_array(games); _render_games(list,games); message.text = "All published games available from the current catalog."
	else: message.text = "Community games could not load. Return to Games to retry."
func _render_games(list: Node,games: Array) -> void:
	for game in games:
		var row = HBoxContainer.new(); list.add_child(row)
		var title = VBoxContainer.new(); title.size_flags_horizontal = Control.SIZE_EXPAND_FILL; row.add_child(title)
		_label(str(game.name),25,Color.WHITE,title); _label("By "+str(game.get("creator","EpikBlox")),17,Color("b0b0b0"),title)
		_button("View game",func(): _detail(game),row)
func _detail(game: Dictionary) -> void:
	if busy or player or world: _leave()
	selected = game
	_page(str(game.name),"By "+str(game.get("creator","EpikBlox")))
	_label(str(game.get("description","Join this game in the native EpikBlox client.")))
	var row = HBoxContainer.new(); content.add_child(row)
	_button("Play",func(): _join(game),row)
	_button("Game page",func(): OS.shell_open(EpikAPI.SITE+str(game.get("url","/games"))),row)
	_label("Game details, ratings, and creator information remain available on the existing game page.",18,Color("b0b0b0"))
func _login() -> void:
	_page("Sign in","Use your existing EpikBlox account. Your password is never saved on this device.")
	var identifier = LineEdit.new(); identifier.context_menu_enabled = false; identifier.placeholder_text = "Username or email"; content.add_child(identifier)
	var password = LineEdit.new(); password.context_menu_enabled = false; password.placeholder_text = "Password"; password.secret = true; content.add_child(password)
	var factor = LineEdit.new(); factor.context_menu_enabled = false; factor.placeholder_text = "Two-factor code, if enabled"; content.add_child(factor)
	var message = _label("")
	var submit: Button
	submit = _button("Sign in",func():
		submit.disabled = true; message.text = "Signing in…"
		var result = await api.login(identifier.text,password.text,factor.text)
		if not is_instance_valid(submit): return
		password.clear(); factor.clear(); submit.disabled = false
		if result.get("loggedIn",false):
			if not pending_launch.is_empty(): _finish_launch()
			elif not selected.is_empty(): _detail(selected)
			else: _catalog()
		else: message.text = str(result.get("error","Sign-in failed. Retry with your account details.")))
	_button("Account help",func(): OS.shell_open(EpikAPI.SITE+"/forgot"))
	identifier.grab_focus()
func _settings() -> void:
	if busy: _leave()
	if player: player.enabled = false; player.release_input()
	_page("Settings","EpikBlox Native "+EpikUpdater.VERSION+" • Godot native renderer")
	_label("Account",25)
	if api.user.is_empty(): _button("Sign in to your account",_login)
	else: _label(str(api.user.get("username",api.user.get("name","Player"))),20)
	var discord = CheckButton.new(); discord.text = "Discord Rich Presence"; discord.button_pressed = presence.enabled; discord.toggled.connect(presence.set_enabled); content.add_child(discord)
	_label("Shows browsing or your current game in Discord. Requires the Discord desktop app. No account credentials are shared.",18)
	var connection_text = _label(presence.status_text(),17)
	var state_timer = Timer.new(); state_timer.wait_time = 2; state_timer.autostart = true; state_timer.timeout.connect(func(): connection_text.text = presence.status_text()); connection_text.add_child(state_timer)
	update_status = _label("Automatic update checks run at startup and every 15 minutes.")
	_button("Check for updates",func(): updater.check())
	_label("Controls: WASD to move · Space to jump · Hold right mouse to turn · Scroll to zoom · 1–3 to equip · T to chat · Esc for the menu.",20)
	if player: _button("Return to game",_hud)
	if not api.user.is_empty(): _button("Sign out",func(): _leave(); await api.logout(); _catalog())
func _update_status(message: String,received: int,total: int) -> void:
	if is_instance_valid(update_status): update_status.text = message
	if update_mode and is_instance_valid(status_label):
		status_label.text = message+ ("  %.1f / %.1f MB" % [received/1000000.0,total/1000000.0] if total>0 else "")
		if progress_bar: progress_bar.max_value = maxi(1,total); progress_bar.value = received
func _loading(game: Dictionary,stage: String) -> void:
	_page(str(game.get("name","Joining game")),"By "+str(game.get("creator","EpikBlox")))
	progress_bar = ProgressBar.new(); progress_bar.show_percentage = false; progress_bar.custom_minimum_size.y = 6; content.add_child(progress_bar)
	status_label = _label(stage,22)
	_button("Cancel",_catalog)
func _join(game: Dictionary) -> void:
	if api.user.is_empty(): selected = game; _login(); return
	_leave(); generation += 1; var run = generation; selected = game; busy = true
	_loading(game,"Loading game data…")
	var map: Dictionary = {}
	if str(game.gameId).begins_with("community:"):
		var response = await api.call_api("/api/community-games/"+str(game.placeId)+"/map?revision="+str(game.get("revision",1)))
		if run!=generation: return
		if not response.get("ok",false): _join_error(str(response.get("error","Could not load this game."))); return
		map = response
	else:
		var path = "res://assets/maps/"+str(game.gameId)+".json"
		if not FileAccess.file_exists(path): _join_error("This map is not included in this checkpoint."); return
		var parsed = JSON.parse_string(FileAccess.get_file_as_string(path))
		if not parsed is Dictionary: _join_error("This map could not be read."); return
		map = parsed
	world = EpikWorld.new(); add_child(world)
	world.progress.connect(func(done,total):
		if run==generation and is_instance_valid(progress_bar): progress_bar.max_value = maxi(1,total); progress_bar.value = done; status_label.text = "Preparing world · "+str(done)+" / "+str(total)+" parts")
	await world.build(map)
	if run!=generation: return
	status_label.text = "Requesting a secure game session…"
	var ticket = await api.call_api("/api/multiplayer-ticket?game="+str(game.gameId).uri_encode()+("&serverId="+str(game.serverId).uri_encode() if game.has("serverId") else ""),HTTPClient.METHOD_POST,"{}")
	if run!=generation: return
	if not ticket.get("ok",false): _join_error(str(ticket.get("error","Could not join. Retry from the game page."))); return
	status_label.text = "Connecting to the game server…"
	var error = connection.connect_game(str(ticket.get("server","")),str(ticket.get("token","")))
	if error!=OK: _join_error("Could not open the game connection. Please retry.")
func _join_error(message: String) -> void:
	busy = false
	if status_label: status_label.text = message
	_button("Retry",func(): _join(selected))
func _load_lab() -> void:
	_leave(); generation += 1; var run = generation; busy = true
	selected = {"gameId":"private-lab","name":"Private gameplay test","creator":"EpikBlox development"}
	_loading(selected,"Preparing the private test map…")
	var map = JSON.parse_string(FileAccess.get_file_as_string("res://assets/maps/private-lab.json"))
	world = EpikWorld.new(); add_child(world); await world.build(map)
	if run!=generation: return
	player = EpikPlayer.new(); player.world = world; player.local_mode = true; add_child(player); player.position = EpikWorld.vec(map.spawns[0]); player.avatar.configure({"name":"Private test"})
	roster["local"] = {"id":"local","name":"Private test"}; local_id = "local"
	presence.set_activity("Private gameplay test")
	busy = false; _hud()
func _hud() -> void:
	_clear(); root.mouse_filter = Control.MOUSE_FILTER_IGNORE
	underwater_tint = ColorRect.new(); underwater_tint.color = Color(0.02,0.25,0.55,0.4); underwater_tint.mouse_filter = Control.MOUSE_FILTER_IGNORE; underwater_tint.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT); underwater_tint.hide(); root.add_child(underwater_tint)
	leaderboard = EpikLeaderboard.new(); root.add_child(leaderboard); leaderboard.set_roster(roster,local_id)
	var top = HBoxContainer.new(); top.position = Vector2(16,16); root.add_child(top)
	_button("Menu",_settings,top)
	health_label = Label.new(); health_label.text = "  "+str(selected.name); top.add_child(health_label)
	var bottom = VBoxContainer.new(); bottom.set_anchors_and_offsets_preset(Control.PRESET_BOTTOM_LEFT); bottom.position = Vector2(16,-240); bottom.size = Vector2(480,220); root.add_child(bottom)
	chat_log = RichTextLabel.new(); chat_log.custom_minimum_size = Vector2(480,150); chat_log.mouse_filter = Control.MOUSE_FILTER_IGNORE; chat_log.bbcode_enabled = false; chat_log.context_menu_enabled = false; chat_log.get_v_scroll_bar().modulate.a = 0; var panel = StyleBoxFlat.new(); panel.bg_color = Color(0,0,0,0.55); panel.content_margin_left = 10; panel.content_margin_top = 8; chat_log.add_theme_stylebox_override("normal",panel); bottom.add_child(chat_log)
	chat = LineEdit.new(); chat.context_menu_enabled = false; chat.placeholder_text = "T to chat"; chat.max_length = 160; bottom.add_child(chat)
	chat.focus_entered.connect(func(): player.enabled = false; player.release_input())
	chat.focus_exited.connect(func(): player.enabled = true)
	chat.text_submitted.connect(func(text_value):
		if not text_value.strip_edges().is_empty() and connection.welcomed: connection.send({"type":"chat","text":text_value})
		chat.clear(); chat.release_focus())
	if player:
		player.enabled = true
		if not player.tool_selected.is_connected(_equip): player.tool_selected.connect(_equip); player.tool_used.connect(_use)
	if player and player.local_mode: chat_log.text = "Private local test. This is not a multiplayer test.\nWASD · Space · Right mouse · Scroll\nTest ramps, stairs, seams, ledges, corners and ceilings."
func _equip(slot: int) -> void:
	if slot not in [0,1,2,3]: return
	equip_sequence += 1
	connection.send({"type":"tool","op":"equip","slot":slot,"equipSeq":equip_sequence})
func _use(aim: Vector3) -> void:
	connection.send({"type":"tool","op":"use","aim":[aim.x,aim.y,aim.z]})
func _message(data: Dictionary) -> void:
	match str(data.get("type","")):
		"welcome":
			local_id = str(data.id); busy = false
			presence.set_activity("Playing "+str(selected.name),"In game",str(selected.get("url","")))
			player = EpikPlayer.new(); player.world = world; player.connection = connection; add_child(player)
			for snapshot in data.get("players",[]): _player_snapshot(snapshot,true)
			world.apply_parts(data.get("world",{}).get("parts",[])); _hud()
		"world":
			if world: world.apply_parts(data.get("parts",[])); world.set_clock(float(data.get("clockHour",14)))
			for snapshot in data.get("players",[]): _player_snapshot(snapshot,false)
		"join": _player_snapshot(data.player,true)
		"leave":
			var id = str(data.id)
			roster.erase(id)
			if leaderboard: leaderboard.set_roster(roster,local_id)
			if players.has(id): players[id].queue_free(); players.erase(id); remote_targets.erase(id)
		"chat":
			if chat_log: chat_log.append_text(str(data.get("name","Player"))+": "+str(data.get("text",""))+"\n")
		"chat-error":
			if chat_log: chat_log.append_text(str(data.get("message","Message could not be sent."))+"\n")
		"error": _disconnected(str(data.get("message","The game connection was rejected.")))
func _player_snapshot(snapshot: Dictionary,initial: bool) -> void:
	var id = str(snapshot.get("id",""))
	if id.is_empty(): return
	if snapshot.has("name") or not roster.has(id):
		roster[id] = {"id":id,"name":str(snapshot.get("name","Player"))}
		if leaderboard: leaderboard.set_roster(roster,local_id)
	if id==local_id and player:
		player.reconcile(snapshot,initial)
		if initial: player.avatar.configure(snapshot)
		if health_label: health_label.text = "  "+str(selected.name)+"   ·   Health "+str(int(snapshot.get("health",100)))
		return
	if not players.has(id):
		var avatar = EpikAvatar.new(); add_child(avatar); avatar.configure(snapshot); avatar.position = EpikWorld.vec(snapshot.get("p")); players[id] = avatar
	remote_targets[id] = {"p":EpikWorld.vec(snapshot.get("p")),"q":EpikWorld.quat(snapshot.get("q")),"state":str(snapshot.get("state","Idle")),"speed":float(snapshot.get("speed",0)),"dead":snapshot.get("dead",false)}
	players[id].equip(int(snapshot.get("equipped",0)))
func _process(dt: float) -> void:
	for id in remote_targets:
		var target: Dictionary = remote_targets[id]; var avatar: EpikAvatar = players[id]
		avatar.position = avatar.position.lerp(target.p,minf(1,dt*18)) if avatar.position.distance_to(target.p)<20 else target.p
		avatar.quaternion = avatar.quaternion.slerp(target.q,minf(1,dt*20)); avatar.visible = not target.dead; avatar.animate(dt,target.speed,target.state)
	if is_instance_valid(underwater_tint) and player and world: underwater_tint.visible = world.underwater(player.camera.global_position)
func _unhandled_input(event: InputEvent) -> void:
	if event is InputEventKey and event.pressed and not event.echo and player:
		if event.physical_keycode==KEY_ESCAPE:
			if chat and chat.has_focus(): chat.release_focus()
			elif content: _hud()
			else: _settings()
			get_viewport().set_input_as_handled()
		elif event.physical_keycode==KEY_TAB and leaderboard and not (chat and chat.has_focus()): leaderboard.visible = not leaderboard.visible; get_viewport().set_input_as_handled()
		elif event.physical_keycode==KEY_T and chat and not chat.has_focus(): chat.grab_focus(); get_viewport().set_input_as_handled()
func _disconnected(reason: String) -> void:
	presence.set_activity("Disconnected")
	busy = false
	if player: player.enabled = false; player.release_input()
	_page("Disconnected",reason)
	_button("Rejoin game",func(): _join(selected))
	_button("Back to Games",_catalog)
func _leave() -> void:
	generation += 1; busy = false; connection.close(); Input.mouse_mode = Input.MOUSE_MODE_VISIBLE
	if player: remove_child(player); player.queue_free(); player = null
	if world: remove_child(world); world.queue_free(); world = null
	for avatar in players.values(): avatar.queue_free()
	players.clear(); remote_targets.clear(); roster.clear(); local_id = ""
	if presence: presence.set_activity("Browsing games")

func _profile(person: Dictionary) -> void:
	if busy or player or world: _leave()
	_page(str(person.username),"Player profile")
	var portrait = EpikSelectableImage.new(); portrait.custom_minimum_size = Vector2(180,180); portrait.expand_mode = TextureRect.EXPAND_IGNORE_SIZE; portrait.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED; content.add_child(portrait)
	var message = _label("Loading profile…")
	var response = await api.call_api("/api/users/"+str(person.playerId))
	if not is_instance_valid(message): return
	if response.get("ok",false): message.text = str(response.get("player",{}).get("bio",""))
	else: message.text = str(response.get("error","Profile could not load."))
	var texture = await api.portrait(str(person.headshot))
	if is_instance_valid(portrait): portrait.texture = texture
	if not is_instance_valid(message): return
	_button("Open full profile",func(): OS.shell_open(EpikAPI.SITE+str(person.url)))
func _launch(value: String) -> void:
	DisplayServer.window_move_to_foreground()
	if value.is_empty(): return
	var launch = EpikLaunch.parse(value)
	if launch.is_empty(): return
	pending_launch = launch
	if api.user.is_empty(): _login()
	else: _finish_launch()
func _finish_launch() -> void:
	var launch = pending_launch.duplicate(); pending_launch.clear(); _leave(); var run = generation
	if launch.get("action")=="build":
		_page("Build","The native editor is not available yet. Your saved creations are unchanged."); _button("Games",_catalog); return
	var id = str(launch.get("game","")); var game = {}
	if id=="test": id = "terrian-test"
	if id.begins_with("community:"):
		var response = await api.call_api("/api/community-games/"+id.trim_prefix("community:"))
		if run!=generation: return
		if not response.get("ok",false): _page("Game unavailable",str(response.get("error","Could not find this game."))); return
		game = response
	else:
		for entry in OFFICIAL:
			if entry.gameId==id: game = entry.duplicate(true); break
	if game.is_empty(): _page("Game unavailable","Could not find this game."); return
	if launch.has("serverId"): game.serverId = launch.serverId
	_join(game)
