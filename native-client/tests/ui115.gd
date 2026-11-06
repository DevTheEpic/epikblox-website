extends SceneTree
var failures = 0
func expect(value: bool,label: String) -> void:
	if value: print("PASS "+label)
	else: failures+=1; push_error(label)
func _initialize(): call_deferred("run")
func run():
	expect(EpikLaunch.parse("epikblox://play?game=crossroads").get("game")=="crossroads","Official Play URI")
	expect(EpikLaunch.parse("epikblox://play?game=community%3A123").get("game")=="community:123","Community Play URI")
	for uri in ["epikblox://evil/play?game=crossroads","epikblox://play?game=crossroads&game=fencing","epikblox://play?game=../../evil","epikblox://play?game=crossroads&serverId=bad","epikblox://play?game=fencing&token=secret","epikblox://play?game=fencing#fragment"]:
		expect(EpikLaunch.parse(uri).is_empty(),"Reject unsafe launch "+uri)
	var scene = load("res://main.tscn").instantiate(); root.add_child(scene)
	while scene.player==null: await process_frame
	expect(scene.leaderboard!=null and scene.leaderboard.rows.get_child_count()==1,"Player list shows actual local test player")
	# Deterministic membership unit test. This is NOT a multiplayer playtest.
	scene.roster["test"] = {"id":"test","name":"Roster unit test"}; scene.leaderboard.set_roster(scene.roster,scene.local_id)
	expect(scene.leaderboard.rows.get_child_count()==2,"Roster addition updates rows")
	scene._message({"type":"leave","id":"test"});expect(scene.leaderboard.rows.get_child_count()==1,"Server leave removes row")
	scene._settings(); await process_frame
	for node in scene.root.find_children("*","ScrollContainer",true,false): expect(node.vertical_scroll_mode==ScrollContainer.SCROLL_MODE_SHOW_NEVER,"Scrolling has no visible scrollbar")
	for node in scene.root.find_children("*","LineEdit",true,false): expect(not node.context_menu_enabled,"Native field has no context menu")
	for node in scene.root.find_children("*","RichTextLabel",true,false): expect(node.selection_enabled and not node.context_menu_enabled,"Text selectable without context menu")
	scene.presence.set_enabled(false); expect(FileAccess.get_file_as_string(scene.presence.activity_path)=="null","Disabling Discord clears activity")
	scene.presence.set_enabled(true); scene.presence.set_activity("Playing test","In game","/games/test")
	var activity = JSON.parse_string(FileAccess.get_file_as_string(scene.presence.activity_path));expect(activity.details=="Playing test" and activity.buttons[0].url==EpikAPI.SITE+"/games/test","Presence contains public game details only")
	var old_generation = scene.generation; scene.busy = true; scene._settings()
	expect(not scene.busy and scene.generation>old_generation and scene.world==null,"Settings cancels a pending join")
	scene.busy = true; old_generation = scene.generation; scene._detail({"name":"Fencing","gameId":"fencing"})
	expect(not scene.busy and scene.generation>old_generation,"Search game result cancels a pending join")
	scene._leave();scene.queue_free();await process_frame
	print("RESULT "+str(failures)+" failures");quit(0 if failures==0 else 1)
