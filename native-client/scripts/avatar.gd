extends Node3D
class_name EpikAvatar
var model: Node3D
var limbs: Dictionary = {}
var originals: Dictionary = {}
var phase = 0.0
var equipped = 0
var tool_node: Node3D
var label: Label3D
func _ready() -> void:
	model = load("res://assets/avatar.glb").instantiate()
	add_child(model)
	for joint_name in ["RightShoulder","LeftShoulder","RightHip","LeftHip","TorsoJoint"]:
		var joint = model.find_child(joint_name,true,false)
		if joint: limbs[joint_name] = joint; originals[joint_name] = joint.rotation
	label = Label3D.new(); label.position.y = 7; label.font_size = 42; label.pixel_size = 0.012; label.billboard = BaseMaterial3D.BILLBOARD_ENABLED; label.no_depth_test = false; add_child(label)
func configure(player: Dictionary) -> void:
	label.text = str(player.get("name",""))
	var colors: Dictionary = player.get("colors",{})
	var keys = {"Head":"head","Torso":"torso","Right_Arm":"rightarm","Left_Arm":"leftarm","Right_Leg":"rightleg","Left_Leg":"leftleg"}
	for node_name in keys:
		var mesh = model.find_child(node_name,true,false)
		if mesh is MeshInstance3D and colors.has(keys[node_name]):
			var mat = StandardMaterial3D.new(); mat.albedo_color = Color(str(colors[keys[node_name]])); mat.roughness = 0.85; mesh.material_override = mat
func animate(dt: float,speed: float,state: String,aiming: bool = false) -> void:
	phase += dt * speed * 0.8
	var stride = sin(phase) * minf(speed/16,1.2) * 0.65 if state in ["Walk","Climb","Swim"] else 0.0
	for name_value in limbs:
		var target: Vector3 = originals[name_value]
		if name_value in ["RightShoulder","LeftHip"]: target.x += stride
		if name_value in ["LeftShoulder","RightHip"]: target.x -= stride
		if state in ["Jump","Fall"] and "Shoulder" in name_value: target.z += -0.5 if name_value == "RightShoulder" else 0.5
		if name_value == "RightShoulder" and (equipped != 0 or aiming): target.x = -PI/2
		limbs[name_value].rotation = limbs[name_value].rotation.lerp(target,minf(1,dt*20))
func equip(slot: int) -> void:
	if slot == equipped: return
	equipped = slot
	if is_instance_valid(tool_node): tool_node.queue_free(); tool_node = null
	var files = {1:"rocketlauncher",2:"sword",3:"slingshot"}
	if not files.has(slot) or not limbs.has("RightShoulder"): return
	tool_node = load("res://assets/" + files[slot] + ".glb").instantiate()
	limbs.RightShoulder.add_child(tool_node)
	tool_node.position = Vector3(-0.5,-0.75,0.36) if slot == 1 else Vector3(-0.5,-1.5,1.5 if slot == 2 else 0.7)
	tool_node.quaternion = Quaternion(Vector3.RIGHT,PI/2) if slot == 3 else Quaternion(Vector3.FORWARD,PI/2)
	tool_node.scale = Vector3.ONE * (0.75 if slot == 1 else 0.5 if slot == 3 else 1.0)
