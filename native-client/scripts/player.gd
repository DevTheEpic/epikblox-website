extends CharacterBody3D
class_name EpikPlayer
signal tool_selected(slot: int)
signal tool_used(aim: Vector3)
var connection: EpikConnection
var world: EpikWorld
var avatar: EpikAvatar
var camera: Camera3D
var enabled = true
var dead = false
var yaw = 0.0
var pitch = -0.18
var distance = 16.0
var current_distance = 16.0
var rotating = false
var jump_requested = false
var jump_held = false
var state = "Idle"
var equipped = 0
var predicted: Dictionary = {}
var correction = Vector3.ZERO
var local_mode = false
var last_grounded = false
var jump_sound: AudioStreamPlayer3D
var land_sound: AudioStreamPlayer3D
var walk_sound: AudioStreamPlayer3D
var footstep_distance = 0.0
var ladder: Dictionary = {}
var climb_cooldown = 0.0

func _ready() -> void:
	collision_layer = 2; collision_mask = 1
	floor_max_angle = EpikMovement.FLOOR_ANGLE
	floor_snap_length = 0.3
	safe_margin = 0.035
	var shape = CapsuleShape3D.new(); shape.radius = EpikMovement.RADIUS; shape.height = EpikMovement.HEIGHT
	var col = CollisionShape3D.new(); col.shape = shape; col.position.y = 3; add_child(col)
	avatar = EpikAvatar.new(); add_child(avatar)
	camera = Camera3D.new(); camera.far = 1800; camera.fov = 70; camera.near = 0.1; add_child(camera); camera.top_level = true; camera.current = true
	jump_sound = _sound("jump.wav",-18); land_sound = _sound("land.wav",-18); walk_sound = _sound("walk.mp3",-24)
func _sound(path: String,volume: float) -> AudioStreamPlayer3D:
	var sound = AudioStreamPlayer3D.new(); sound.stream = load("res://assets/"+path); sound.volume_db = volume; sound.position.y = 2; add_child(sound); return sound
func _notification(what: int) -> void:
	if what == NOTIFICATION_APPLICATION_FOCUS_OUT: release_input()
func release_input() -> void:
	rotating = false; jump_requested = false; jump_held = false
	Input.mouse_mode = Input.MOUSE_MODE_VISIBLE
func _input(event: InputEvent) -> void:
	if event is InputEventMouseButton and event.button_index==MOUSE_BUTTON_RIGHT and not event.pressed and rotating:
		rotating = false
		if distance>=0.5: Input.mouse_mode = Input.MOUSE_MODE_VISIBLE
func _unhandled_input(event: InputEvent) -> void:
	if not enabled or dead: return
	if event is InputEventMouseButton:
		if event.button_index == MOUSE_BUTTON_RIGHT:
			rotating = event.pressed
			Input.mouse_mode = Input.MOUSE_MODE_CAPTURED if rotating else Input.MOUSE_MODE_VISIBLE
			get_viewport().set_input_as_handled()
		if event.pressed and event.button_index in [MOUSE_BUTTON_WHEEL_UP,MOUSE_BUTTON_WHEEL_DOWN]:
			distance = clampf(distance + (-2.0 if event.button_index == MOUSE_BUTTON_WHEEL_UP else 2.0),EpikMovement.CAMERA_MIN,EpikMovement.CAMERA_MAX)
		if event.button_index == MOUSE_BUTTON_LEFT and event.pressed and equipped != 0:
			tool_used.emit(aim_direction())
	if event is InputEventMouseMotion and (rotating or distance < 0.5):
		yaw -= event.relative.x * EpikMovement.CAMERA_SENSITIVITY
		pitch = clampf(pitch-event.relative.y*EpikMovement.CAMERA_SENSITIVITY,-1.3,1.3)
	if event is InputEventKey and not event.echo:
		if event.physical_keycode == KEY_SPACE:
			if event.pressed and not jump_held: jump_requested = true
			jump_held = event.pressed
		if event.pressed and event.physical_keycode >= KEY_0 and event.physical_keycode <= KEY_9:
			tool_selected.emit(int(event.physical_keycode-KEY_0))
func aim_direction() -> Vector3:
	var screen = get_viewport().get_visible_rect().size/2 if rotating or distance < 0.5 else get_viewport().get_mouse_position()
	var origin = camera.project_ray_origin(screen); var ray = camera.project_ray_normal(screen)
	var query = PhysicsRayQueryParameters3D.create(origin,origin+ray*1000,1,[get_rid()])
	var hit = get_world_3d().direct_space_state.intersect_ray(query)
	var target: Vector3 = hit.position if not hit.is_empty() else origin+ray*1000
	return (target-(global_position+Vector3(0,4.5,0))).normalized()
func _physics_process(dt: float) -> void:
	if not is_instance_valid(world): return
	var input = Vector2.ZERO
	var focused = get_viewport().gui_get_focus_owner() == null and DisplayServer.window_is_focused()
	if enabled and not dead and focused:
		input = Vector2(float(Input.is_physical_key_pressed(KEY_D))-float(Input.is_physical_key_pressed(KEY_A)),float(Input.is_physical_key_pressed(KEY_S))-float(Input.is_physical_key_pressed(KEY_W))).limit_length(1)
	var direction = Basis(Vector3.UP,yaw)*Vector3(input.x,0,input.y)
	var jump = jump_requested and enabled and not dead and focused
	jump_requested = false
	var grounded = is_on_floor()
	climb_cooldown = maxf(0,climb_cooldown-dt)
	ladder = world.find_ladder(global_position,direction,ladder) if climb_cooldown<=0 else {}
	var climbing = not ladder.is_empty()
	var swimming = world.underwater(global_position+Vector3(0,3,0))
	velocity.x = direction.x*EpikMovement.WALK_SPEED
	velocity.z = direction.z*EpikMovement.WALK_SPEED
	if grounded and velocity.y<0: velocity.y = 0
	if climbing:
		velocity.y = 11.2 if direction.length_squared()>0.01 else 0.0
		if jump: velocity.y = EpikMovement.JUMP_SPEED; ladder = {}; climb_cooldown = 0.3
	elif swimming:
		velocity.y = 11.2 if jump_held and enabled else -2.0
	elif jump and grounded:
		velocity.y = EpikMovement.JUMP_SPEED; jump_sound.play()
	else: velocity.y -= EpikMovement.GRAVITY*dt
	if not correction.is_zero_approx():
		var change = correction * minf(1,dt*20)
		# Reconciliation moves the collider only through clear space. A major correction is explicit.
		if not test_move(global_transform,change): global_position += change
		correction -= change
	var before = global_position
	if grounded and direction.length_squared()>0.01 and test_move(global_transform,Vector3(velocity.x,0,velocity.z)*dt): _try_step(Vector3(velocity.x,0,velocity.z)*dt)
	move_and_slide()
	if local_mode and direction.length_squared()>0.01:
		for i in get_slide_collision_count():
			var collision = get_slide_collision(i)
			var rigid = collision.get_collider()
			if rigid is RigidBody3D:
				var desired = direction*8-Vector3(rigid.linear_velocity.x,0,rigid.linear_velocity.z)
				rigid.apply_central_impulse(desired.limit_length(120*dt)*rigid.mass)
	var speed = Vector2(global_position.x-before.x,global_position.z-before.z).length()/maxf(dt,0.001)
	state = "Climb" if climbing else "Swim" if swimming else "Walk" if is_on_floor() and speed>0.2 else "Idle" if is_on_floor() else "Jump" if velocity.y>0 else "Fall"
	if is_on_floor() and not last_grounded and velocity.y<=0: land_sound.play()
	last_grounded = is_on_floor()
	if state == "Walk":
		footstep_distance += speed*dt
		if footstep_distance>7: footstep_distance = 0; walk_sound.play()
	else: footstep_distance = 0; walk_sound.stop()
	if direction.length_squared()>0.01 or rotating or distance<0.5 or equipped != 0:
		avatar.rotation.y = yaw+PI if rotating or distance<0.5 or equipped != 0 else atan2(direction.x,direction.z)
	avatar.animate(dt,speed,state,equipped != 0)
	if not local_mode and connection and connection.welcomed:
		var frame = connection.input_frame(direction.x,direction.z,jump,avatar.rotation.y)
		predicted[int(frame.n)] = global_position
	if local_mode and global_position.y < -120: global_position = world.vec(world.data.get("spawns",[[0,8,0]])[0]); velocity = Vector3.ZERO
func _try_step(motion: Vector3) -> void:
	var rise = Vector3.UP*EpikMovement.STEP_HEIGHT
	if test_move(global_transform,rise): return
	var raised = global_transform.translated(rise)
	if test_move(raised,motion): return
	var moved = raised.translated(motion)
	var hit = KinematicCollision3D.new()
	if test_move(moved,-rise-Vector3.UP*0.2,hit) and hit.get_normal().dot(Vector3.UP)>cos(EpikMovement.FLOOR_ANGLE):
		var destination = moved.origin+hit.get_travel()
		if destination.y>global_position.y+0.05: global_position = destination; velocity.y = 0
func reconcile(snapshot: Dictionary,force: bool = false) -> void:
	var changed = connection.acknowledge(snapshot) if connection else false
	var authoritative = EpikWorld.vec(snapshot.get("p"))
	var ack = int(snapshot.get("ack",0))
	if force or changed or global_position.distance_to(authoritative)>EpikMovement.RECONCILE_TELEPORT:
		global_position = authoritative; velocity = EpikWorld.vec(snapshot.get("v")); predicted.clear(); correction = Vector3.ZERO
	elif predicted.has(ack):
		var reference = EpikWorld.vec(snapshot.get("ackPosition"),authoritative)
		var error: Vector3 = reference-predicted[ack]
		if error.length()>EpikMovement.RECONCILE_DEADBAND:
			correction += error
			for n in predicted: predicted[n] += error
	for n in predicted.keys():
		if n<=ack: predicted.erase(n)
	dead = bool(snapshot.get("dead",false))
	avatar.visible = not dead and distance>=0.5
	var slot = int(snapshot.get("equipped",0))
	equipped = slot; avatar.equip(slot)
func _process(dt: float) -> void:
	if not camera or not world: return
	var pivot = global_position+Vector3(0,4.8,0)
	var rotation_value = Basis.from_euler(Vector3(pitch,yaw,0))
	var target = pivot+rotation_value*Vector3(0,0,distance)
	var collision = get_world_3d().direct_space_state.intersect_ray(PhysicsRayQueryParameters3D.create(pivot,target,1,[get_rid()])) if distance>0.5 else {}
	var allowed = maxf(0.3,pivot.distance_to(collision.position)-0.3) if not collision.is_empty() else distance
	if allowed<current_distance: current_distance = allowed
	elif allowed>current_distance+0.15: current_distance = lerpf(current_distance,allowed,minf(1,dt*12))
	camera.global_transform = Transform3D(rotation_value,pivot+rotation_value*Vector3(0,0,current_distance))
	avatar.visible = distance>=0.5 and not dead
	if enabled and distance<0.5 and DisplayServer.window_is_focused() and get_viewport().gui_get_focus_owner()==null: Input.mouse_mode = Input.MOUSE_MODE_CAPTURED
