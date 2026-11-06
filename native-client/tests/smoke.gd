extends SceneTree
var failures: Array = []
func expect(ok: bool,label: String) -> void:
	if not ok: failures.append(label); push_error(label)
	else: print("PASS "+label)
func _initialize() -> void:
	call_deferred("run")
func run() -> void:
	expect(EpikUpdater.newer("0.2.0","0.1.99"),"Semantic update comparison")
	expect(not EpikUpdater.newer("0.1.0","0.1.0"),"No repeated install of current version")
	expect(not EpikUpdater.newer("0.0.9","0.1.0"),"No automatic downgrade")
	var manifest = {"channel":"native-preview","version":"0.1.1","components":[]}
	for name_value in ["engine.zip","client.pck"]: manifest.components.append({"name":name_value,"sha256":"a".repeat(64),"unpacked_sha256":"c".repeat(64),"size":100,"parts":[{"path":"/native-preview/files/a.bin","sha256":"b".repeat(64),"size":100}]})
	expect(EpikUpdater.valid_manifest(manifest),"Valid update components")
	var invalid = manifest.duplicate(true); invalid.version = "0.1.foo/bar"
	expect(not EpikUpdater.valid_manifest(invalid),"Updater rejects version path injection")
	invalid = manifest.duplicate(true); invalid.components[0].parts[0].path = "/native-preview/files/../../evil.exe"
	expect(not EpikUpdater.valid_manifest(invalid),"Updater rejects path traversal")
	invalid = manifest.duplicate(true); invalid.components[0].parts[0].size = 9
	expect(not EpikUpdater.valid_manifest(invalid),"Updater rejects length mismatch")
	invalid = manifest.duplicate(true); invalid.components[0].name = "client.pck"
	expect(not EpikUpdater.valid_manifest(invalid),"Updater rejects duplicate components")
	var connection = EpikConnection.new(); root.add_child(connection)
	connection.pending = [{"n":1},{"n":2},{"n":3}]
	connection.acknowledge({"ack":2,"revision":0}); expect(connection.pending.size()==1 and connection.pending[0].n==3,"Acknowledgements keep only unprocessed input")
	connection.acknowledge({"ack":3,"revision":2}); expect(connection.pending.is_empty() and connection.revision==2,"Respawn revision clears stale input")
	connection.free()
	for name_value in ["private-lab","crossroads","terrian-test","fencing"]:
		var map = JSON.parse_string(FileAccess.get_file_as_string("res://assets/maps/"+name_value+".json"))
		var world = EpikWorld.new(); root.add_child(world)
		var start = Time.get_ticks_msec()
		await world.build(map)
		expect(world.bodies.size()>0,"Map colliders: "+name_value)
		print("MEASURE "+name_value+" parts="+str(map.parts.size())+" build_ms="+str(Time.get_ticks_msec()-start)+" batches="+str(world.batches.size()))
		if name_value=="private-lab": expect(world.ladders.size()>0,"Detect actual ladder rungs")
		if name_value=="terrian-test":
			expect(world.terrain_height(-120,-120)==map.terrain.heights[0],"Terrain matches heightfield corner")
			expect(world.terrain_height(-121,0)==null,"Terrain bounds respected")
			var terrain_player = EpikPlayer.new(); terrain_player.world = world; terrain_player.local_mode = true; root.add_child(terrain_player); terrain_player.position = Vector3(-48,25,56)
			for i in 120: await physics_frame
			expect(terrain_player.is_on_floor(),"Terrain triangles collide from above")
			expect(absf(terrain_player.position.y-float(world.terrain_height(-48,56)))<1,"Terrain rendering and collider heights agree")
			terrain_player.free()
		if name_value=="private-lab":
			var player = EpikPlayer.new(); player.world = world; player.local_mode = true; root.add_child(player); player.position = Vector3(0,4,62)
			for i in 90: await physics_frame
			expect(player.is_on_floor(),"Capsule settles on baseplate")
			expect(absf(player.position.y)<0.2,"Feet stay at ground level")
			var y = player.position.y; var high = y
			player.velocity.y = EpikMovement.JUMP_SPEED
			for i in 60: await physics_frame; high = maxf(high,player.position.y)
			expect(high-y>5 and high-y<8,"Jump apex within existing baseline range")
			expect(player.is_on_floor(),"Jump returns to grounded state")
			print("MEASURE jump_height="+str(high-y)+" landing_y="+str(player.position.y))
			player.free()
		world.free()
		await process_frame
	print("RESULT "+str(failures.size())+" failures")
	quit(0 if failures.is_empty() else 1)
