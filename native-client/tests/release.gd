extends SceneTree
func _initialize(): call_deferred("run")
func run():
	var args = OS.get_cmdline_user_args()
	if args.is_empty(): push_error("Pass the staged native-release.json path."); quit(1); return
	var manifest = JSON.parse_string(FileAccess.get_file_as_string(args[0]))
	if not manifest is Dictionary or not EpikUpdater.valid_manifest(manifest): push_error("Release manifest rejected"); quit(1); return
	print("PASS actual release manifest accepted")
	if EpikUpdater.newer(manifest.version,EpikUpdater.VERSION): push_error("Pack and feed versions do not match"); quit(1); return
	print("PASS feed does not repeatedly install the current version")
	quit()
