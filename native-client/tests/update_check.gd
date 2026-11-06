extends SceneTree
func _initialize(): call_deferred("run")
func run():
	var updater = EpikUpdater.new(); root.add_child(updater)
	updater.status.connect(func(message,_received,_total): print(message))
	updater.available.connect(func(_manifest): push_error("Unexpected newer version while verifying the current release"))
	await updater.check()
	updater.queue_free(); await process_frame; quit()
