extends SceneTree
func _initialize(): call_deferred("run")
func run():
	root.size = Vector2i(1280,800)
	var scene = load("res://main.tscn").instantiate(); root.add_child(scene)
	await process_frame
	scene._settings()
	var search: EpikSearch = scene.content.get_child(0).get_child(1)
	search.input.text = "te"; await search._query()
	var portrait = await scene.api.portrait("/api/avatar-image?user=Test&view=headshot&format=png")
	if portrait==null or not search.panel.visible or search.results.get_child_count()<5: push_error("Live search/headshot failed"); quit(1); return
	print("PASS live native search and real player portrait")
	await process_frame; await RenderingServer.frame_post_draw
	root.get_texture().get_image().save_png(OS.get_environment("EPIKBLOX_QA_OUTPUT").path_join("native-search.png"))
	print("CAPTURE native-search")
	scene.light_theme = true; scene._settings(); await process_frame; await RenderingServer.frame_post_draw
	root.get_texture().get_image().save_png(OS.get_environment("EPIKBLOX_QA_OUTPUT").path_join("native-light-settings.png"))
	quit()
