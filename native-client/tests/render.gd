extends SceneTree
func _initialize(): call_deferred("run")
func capture(name_value: String):
	await create_timer(1).timeout
	await RenderingServer.frame_post_draw
	var image = root.get_texture().get_image()
	image.save_png(OS.get_environment("EPIKBLOX_QA_OUTPUT").path_join(name_value+".png"))
	print("CAPTURE "+name_value)
func run():
	root.size = Vector2i(1280,800)
	var scene = load("res://main.tscn").instantiate(); root.add_child(scene)
	while scene.player == null: await process_frame
	await capture("native-lab")
	scene._loading({"name":"Terrian Test","creator":"EpikBlox"},"Preparing world · 1,200 / 1,728 parts")
	await capture("native-loading")
	scene._settings()
	await capture("native-settings")
	scene._leave()
	var world = EpikWorld.new(); root.add_child(world)
	await world.build(JSON.parse_string(FileAccess.get_file_as_string("res://assets/maps/terrian-test.json")))
	var camera = Camera3D.new(); root.add_child(camera); camera.position = Vector3(-48,38,70); camera.look_at(Vector3(0,4,0)); camera.current = true
	scene._clear()
	await capture("native-terrain")
	quit()
