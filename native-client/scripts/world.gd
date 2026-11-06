extends Node3D
class_name EpikWorld
signal progress(done: int,total: int)
var data: Dictionary = {}
var bodies: Dictionary = {}
var instances: Dictionary = {}
var batches: Dictionary = {}
var terrain: Dictionary = {}
var water_level = -INF
var sky_material: ShaderMaterial
var base_material: ShaderMaterial
var shapes: Dictionary = {}
var meshes: Dictionary = {}
var test_platforms: Array = []
var test_loose: Array = []
var test_time = 0.0
var ladders: Array = []

static func vec(a, fallback = Vector3.ZERO) -> Vector3:
	return Vector3(float(a[0]),float(a[1]),float(a[2])) if a is Array and a.size() >= 3 else fallback
static func quat(a) -> Quaternion:
	if not a is Array or a.size() != 4: return Quaternion.IDENTITY
	var q = Quaternion(float(a[0]),float(a[1]),float(a[2]),float(a[3]))
	return q.normalized() if q.length_squared() > 0.001 else Quaternion.IDENTITY

func build(map: Dictionary) -> void:
	data = map
	base_material = ShaderMaterial.new()
	base_material.shader = load("res://shaders/surfaces.gdshader")
	base_material.set_shader_parameter("atlas",load("res://assets/surfaces.png"))
	_setup_environment()
	var parts: Array = map.get("parts",[])
	# Batch renderable parts by primitive and transparency; collider dimensions stay independent.
	var counts: Dictionary = {}
	for p in parts:
		if float(p.get("alpha",1)) <= 0: continue
		var key = _key(p)
		counts[key] = counts.get(key,0) + 1
	for key in counts:
		var multi = MultiMesh.new()
		multi.transform_format = MultiMesh.TRANSFORM_3D
		multi.use_colors = true
		multi.mesh = _mesh(int(str(key).split(":")[0]))
		multi.instance_count = counts[key]
		var node = MultiMeshInstance3D.new()
		node.multimesh = multi
		var mat: Material = base_material
		if not str(key).begins_with("1:") or str(key).ends_with(":transparent"):
			var flat = StandardMaterial3D.new()
			flat.vertex_color_use_as_albedo = true
			flat.roughness = 0.88
			if str(key).ends_with(":transparent"): flat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
			mat = flat
		node.material_override = mat
		add_child(node)
		batches[key] = {"node":node,"next":0}
	for i in parts.size():
		_add_part(str(i),parts[i])
		if i % 80 == 0:
			progress.emit(i,parts.size())
			await get_tree().process_frame
			if not is_inside_tree(): return
	_detect_ladders(parts)
	terrain = map.get("terrain",{})
	if not terrain.is_empty() and terrain.has("heights"): _build_terrain()
	progress.emit(parts.size(),parts.size())

func _key(p: Dictionary) -> String:
	return str(int(p.get("visualShape",p.get("shape",1)))) + (":transparent" if float(p.get("alpha",1)) < 0.99 else ":opaque")
func _mesh(shape: int) -> Mesh:
	if meshes.has(shape): return meshes[shape]
	var m: Mesh
	if shape == 0:
		var sphere = SphereMesh.new(); sphere.radius = 0.5; sphere.height = 1; sphere.radial_segments = 16; sphere.rings = 8; m = sphere
	elif shape == 2 or shape == 3:
		var cylinder = CylinderMesh.new(); cylinder.top_radius = 0.5; cylinder.bottom_radius = 0.5; cylinder.height = 1; cylinder.radial_segments = 16; m = cylinder
	else:
		var box = BoxMesh.new(); box.size = Vector3.ONE; m = box
	meshes[shape] = m
	return m
func _transform(p: Dictionary,visual: bool) -> Transform3D:
	var position_value = vec(p.get("visualPosition",p.get("p")) if visual else p.get("p"))
	var size_value = vec(p.get("visualSize",p.get("s")) if visual else p.get("s"),Vector3.ONE).max(Vector3.ONE * 0.01)
	var basis_value = Basis(quat(p.get("q")))
	var shape = int(p.get("visualShape",p.get("shape",1)) if visual else p.get("shape",1))
	if shape == 2:
		basis_value = basis_value * Basis(Vector3.FORWARD,PI / 2)
		size_value = Vector3(size_value.y,size_value.x,size_value.z)
	return Transform3D(basis_value.scaled_local(size_value),position_value)
func _add_part(id: String,p: Dictionary) -> void:
	if instances.has(id) or bodies.has(id): return
	if float(p.get("alpha",1)) > 0:
		var key = _key(p)
		if batches.has(key) and batches[key].next < batches[key].node.multimesh.instance_count:
			var index = int(batches[key].next)
			batches[key].next += 1
			var multi: MultiMesh = batches[key].node.multimesh
			multi.set_instance_transform(index,_transform(p,true))
			var color = Color(str(p.get("color","#999999"))); color.a = float(p.get("alpha",1))
			multi.set_instance_color(index,color.srgb_to_linear())
			instances[id] = {"multi":multi,"index":index,"definition":p}
		else:
			var mesh_node = MeshInstance3D.new()
			mesh_node.mesh = _mesh(int(p.get("shape",1)))
			var flat = StandardMaterial3D.new(); flat.albedo_color = Color(str(p.get("color","#999999"))); flat.roughness = 0.88
			mesh_node.material_override = flat
			mesh_node.transform = _transform(p,true)
			add_child(mesh_node)
			instances[id] = {"node":mesh_node,"definition":p}
	if not p.get("solid",true): return
	var body = AnimatableBody3D.new()
	body.sync_to_physics = false
	body.collision_layer = 1
	body.collision_mask = 0
	var collider = CollisionShape3D.new()
	var size_value = vec(p.get("s"),Vector3.ONE).max(Vector3.ONE * 0.01)
	var kind = int(p.get("shape",1))
	var cache_key = str(kind) + ":" + str(size_value)
	if not shapes.has(cache_key):
		var shape: Shape3D
		if kind == 1:
			var box = BoxShape3D.new(); box.size = size_value; shape = box
		elif kind == 0 and is_equal_approx(size_value.x,size_value.y) and is_equal_approx(size_value.y,size_value.z):
			var sphere = SphereShape3D.new(); sphere.radius = size_value.x / 2; shape = sphere
		else:
			var vertices = _mesh(kind).get_faces()
			var basis_value = Basis.IDENTITY
			if kind == 2: basis_value = Basis(Vector3.FORWARD,PI / 2); size_value = Vector3(size_value.y,size_value.x,size_value.z)
			for i in vertices.size(): vertices[i] = basis_value * (vertices[i] * size_value)
			var convex = ConvexPolygonShape3D.new(); convex.points = vertices; shape = convex
		shapes[cache_key] = shape
	collider.shape = shapes[cache_key]
	body.add_child(collider)
	body.transform = Transform3D(Basis(quat(p.get("q"))),vec(p.get("p")))
	add_child(body)
	bodies[id] = body
	if data.get("privateDevelopment",false) and p.get("nativeTestMotion",false): test_platforms.append({"id":id,"start":body.position})
	if data.get("privateDevelopment",false) and p.get("nativeTestMovable",false):
		body.collision_layer = 0
		var rigid = RigidBody3D.new(); rigid.mass = maxf(1,size_value.x*size_value.y*size_value.z); rigid.continuous_cd = true
		var physical = PhysicsMaterial.new(); physical.friction = 0.7; physical.bounce = 0.0; rigid.physics_material_override = physical
		var rigid_shape = CollisionShape3D.new(); rigid_shape.shape = collider.shape; rigid.add_child(rigid_shape); rigid.transform = body.transform; add_child(rigid)
		test_loose.append({"id":id,"body":rigid})

func apply_parts(parts: Array) -> void:
	for part in parts:
		var id = str(int(part.get("id",-1)))
		if part.has("definition") and not instances.has(id): _add_part(id,part.definition)
		if part.get("gone",false):
			if instances.has(id):
				var entry: Dictionary = instances[id]
				if entry.has("multi"): entry.multi.set_instance_transform(entry.index,Transform3D(Basis.IDENTITY.scaled(Vector3.ZERO),Vector3.ZERO))
				else: entry.node.hide()
			if bodies.has(id): bodies[id].collision_layer = 0
			continue
		if not instances.has(id): continue
		var item: Dictionary = instances[id]
		var definition: Dictionary = item.definition.duplicate()
		if part.has("p"): definition.p = part.p; definition.erase("visualPosition")
		if part.has("q"): definition.q = part.q
		if item.has("multi"):
			item.multi.set_instance_transform(item.index,_transform(definition,true))
			if part.has("color"): item.multi.set_instance_color(item.index,Color(str(part.color)).srgb_to_linear())
		else: item.node.transform = _transform(definition,true); item.node.show()
		if bodies.has(id):
			bodies[id].collision_layer = 1
			bodies[id].transform = Transform3D(Basis(quat(definition.get("q"))),vec(definition.get("p")))

func _setup_environment() -> void:
	var env = Environment.new()
	env.background_mode = Environment.BG_SKY
	env.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
	env.ambient_light_color = Color(0.78,0.84,1)
	env.ambient_light_energy = 0.3
	sky_material = ShaderMaterial.new(); sky_material.shader = load("res://shaders/sky.gdshader")
	sky_material.set_shader_parameter("day_atlas",load("res://assets/day-sky.png"))
	sky_material.set_shader_parameter("night_atlas",load("res://assets/night-sky.png"))
	var sky = Sky.new(); sky.sky_material = sky_material; env.sky = sky
	var node = WorldEnvironment.new(); node.environment = env; add_child(node)
	var sun = DirectionalLight3D.new(); sun.rotation_degrees = Vector3(-54,-35,0); sun.light_energy = 0.55; sun.shadow_enabled = true; sun.directional_shadow_max_distance = 110; add_child(sun)
	set_clock(float(data.get("clockHour",14)))
func set_clock(hour: float) -> void:
	if sky_material: sky_material.set_shader_parameter("night_amount",clampf((absf(hour - 12) - 5) / 2,0,1))
func _terrain_point(i: int,j: int) -> Vector3:
	return Vector3(terrain.origin[0] + i * terrain.cell,terrain.heights[j * (int(terrain.columns) + 1) + i],terrain.origin[1] + j * terrain.cell)
func _surface(triangles: Array,material: Material,solid: bool) -> void:
	if triangles.is_empty(): return
	var st = SurfaceTool.new(); st.begin(Mesh.PRIMITIVE_TRIANGLES)
	for tri in triangles:
		var normal: Vector3 = (tri[1] - tri[0]).cross(tri[2] - tri[0]).normalized()
		for point in [tri[2],tri[1],tri[0]]:
			st.set_normal(normal); st.set_uv(Vector2(point.x,point.z) / 12.0); st.add_vertex(point)
	var node = MeshInstance3D.new(); node.mesh = st.commit(); node.material_override = material; add_child(node)
	if solid:
		var body = StaticBody3D.new(); var collision = CollisionShape3D.new(); collision.shape = node.mesh.create_trimesh_shape(); body.add_child(collision); add_child(body)
func _build_terrain() -> void:
	var by_material: Dictionary = {}
	var water: Array = []
	water_level = float(terrain.get("waterLevel",-INF))
	for j in int(terrain.rows):
		for i in int(terrain.columns):
			var name_value = str(terrain.materials[j * int(terrain.columns) + i])
			if not by_material.has(name_value): by_material[name_value] = []
			var a = _terrain_point(i,j); var b = _terrain_point(i+1,j); var c = _terrain_point(i,j+1); var d = _terrain_point(i+1,j+1)
			for tri in [[a,c,b],[b,c,d]]:
				by_material[name_value].append(tri)
				var polygon: Array = []
				for k in 3:
					var p: Vector3 = tri[k]; var q: Vector3 = tri[(k+1)%3]
					if p.y < water_level: polygon.append(Vector3(p.x,water_level+0.025,p.z))
					if (p.y < water_level) != (q.y < water_level):
						var edge = p.lerp(q,(water_level-p.y)/(q.y-p.y)); edge.y = water_level+0.025; polygon.append(edge)
				for k in range(1,polygon.size()-1): water.append([polygon[0],polygon[k],polygon[k+1]])
	for name_value in by_material:
		var mat = StandardMaterial3D.new()
		var texture_name = name_value if name_value in ["grass","rock","sand"] else "rock"
		mat.albedo_texture = load("res://assets/" + texture_name + ".png")
		mat.roughness = 0.95; mat.metallic_specular = 0.1; mat.cull_mode = BaseMaterial3D.CULL_DISABLED
		_surface(by_material[name_value],mat,true)
	var walls: Array = []
	var boundaries: Array = []
	for i in int(terrain.columns): boundaries.append([_terrain_point(i,0),_terrain_point(i+1,0)]); boundaries.append([_terrain_point(i+1,int(terrain.rows)),_terrain_point(i,int(terrain.rows))])
	for j in int(terrain.rows): boundaries.append([_terrain_point(0,j+1),_terrain_point(0,j)]); boundaries.append([_terrain_point(int(terrain.columns),j),_terrain_point(int(terrain.columns),j+1)])
	for edge in boundaries:
		var a: Vector3 = edge[0]; var b: Vector3 = edge[1]; var c = Vector3(a.x,float(terrain.bottom),a.z); var d = Vector3(b.x,float(terrain.bottom),b.z)
		walls.append([a,b,c]); walls.append([b,d,c])
	var wall_mat = StandardMaterial3D.new(); wall_mat.albedo_texture = load("res://assets/rock.png"); wall_mat.roughness = 0.95; wall_mat.cull_mode = BaseMaterial3D.CULL_DISABLED; _surface(walls,wall_mat,true)
	var water_mat = ShaderMaterial.new(); water_mat.shader = load("res://shaders/water.gdshader"); water_mat.set_shader_parameter("water_texture",load("res://assets/water.png"))
	_surface(water,water_mat,false)
func terrain_height(x: float,z: float):
	if terrain.is_empty(): return null
	var u = (x-float(terrain.origin[0]))/float(terrain.cell); var v = (z-float(terrain.origin[1]))/float(terrain.cell)
	if u<0 or v<0 or u>float(terrain.columns) or v>float(terrain.rows): return null
	var i = mini(int(terrain.columns)-1,int(floor(u))); var j = mini(int(terrain.rows)-1,int(floor(v)))
	var a = u-i; var b = v-j; var n = int(terrain.columns)+1; var k = j*n+i
	var h = terrain.heights
	return h[k]+(h[k+1]-h[k])*a+(h[k+n]-h[k])*b if a+b<=1 else h[k+n+1]+(h[k+n]-h[k+n+1])*(1-a)+(h[k+1]-h[k+n+1])*(1-b)
func underwater(point: Vector3) -> bool:
	var ground = terrain_height(point.x,point.z)
	return ground != null and point.y < water_level and float(ground) < water_level

func _physics_process(dt: float) -> void:
	if not data.get("privateDevelopment",false): return
	test_time += dt
	for entry in test_platforms:
		var p: Vector3 = entry.start + Vector3(sin(test_time*0.5)*12,0,0)
		var old: Vector3 = bodies[entry.id].position
		bodies[entry.id].constant_linear_velocity = (p-old)/dt
		apply_parts([{"id":int(entry.id),"p":[p.x,p.y,p.z]}])
	for entry in test_loose:
		var body: RigidBody3D = entry.body
		var visual: Dictionary = instances[entry.id]
		var size_value = vec(visual.definition.s)
		visual.multi.set_instance_transform(visual.index,Transform3D(body.basis.scaled_local(size_value),body.position))

func _detect_ladders(parts: Array) -> void:
	var columns: Dictionary = {}
	for id in parts.size():
		var p: Dictionary = parts[id]; var size_value = vec(p.get("s"),Vector3.ONE)
		if not p.get("solid",true) or int(p.get("shape",1))!=1 or size_value.y>1.35 or size_value.y<0.1: continue
		var axis = 0 if size_value.x>=size_value.z else 2; var width = size_value[axis]; var depth = size_value[2-axis]
		if width<1.4 or width>18 or depth>2 or width<depth*1.7: continue
		var basis_value = Basis(quat(p.get("q"))); var along = basis_value*(Vector3.RIGHT if axis==0 else Vector3.BACK)
		if absf(along.y)>0.12 or absf((basis_value*Vector3.UP).y)<0.95: continue
		if along.x < -0.01 or (absf(along.x)<0.01 and along.z<0): along = -along
		var point = vec(p.get("p")); var key = str(roundi(point.x*2))+":"+str(roundi(point.z*2))+":"+str(roundi(atan2(along.z,along.x)*20))+":"+str(roundi(width))
		if not columns.has(key): columns[key] = []
		columns[key].append({"id":id,"p":point,"along":along,"width":width,"depth":depth,"height":size_value.y})
	for column in columns.values():
		column.sort_custom(func(a,b): return a.p.y<b.p.y)
		var run: Array = []
		for rung in column:
			if not run.is_empty() and (rung.p.y-run[-1].p.y>4 or rung.p.y-run[-1].p.y<0.35): _ladder_run(run); run = []
			run.append(rung)
		_ladder_run(run)
func _ladder_run(run: Array) -> void:
	if run.size()<3 or run[-1].p.y-run[0].p.y<3: return
	var first: Dictionary = run[0]
	ladders.append({"p":first.p,"along":first.along,"width":first.width,"depth":first.depth,"low":first.p.y-first.height/2,"high":run[-1].p.y+run[-1].height/2,"parts":run.map(func(r): return str(r.id))})
func find_ladder(feet: Vector3,direction: Vector3,locked: Dictionary) -> Dictionary:
	for ladder in ladders:
		if feet.y+4<ladder.low or feet.y>ladder.high+0.55: continue
		var delta: Vector3 = feet-ladder.p; var along: Vector3 = ladder.along; var across = Vector3(-along.z,0,along.x); var side = delta.dot(across)
		if absf(delta.dot(along))>ladder.width/2+0.5 or absf(side)>ladder.depth/2+EpikMovement.RADIUS+0.3: continue
		var nearby = 0
		for id in ladder.parts:
			if bodies.has(id) and bodies[id].collision_layer!=0 and bodies[id].position.y>=feet.y-2 and bodies[id].position.y<=feet.y+7: nearby += 1
		if nearby>=2 and (direction.dot(across)*-side>0.025 or ladder==locked): return ladder
	return {}
