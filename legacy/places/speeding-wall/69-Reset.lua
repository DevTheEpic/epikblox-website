--clockwork

bin = script.Parent

gyro = Instance.new("BodyGyro")
gyro.maxTorque = Vector3.new(5e+005,0,0)
gyro.cframe = CFrame.fromAxisAngle(Vector3.new(0,0,1),math.pi/2)

function onButton1Down(mouse)

	local player = game.Players.LocalPlayer
	if player == nil then return end

	if player.Character.Torso:findFirstChild("BodyGyro") ~= nil then
		player.Character.Torso:findFirstChild("BodyGyro"):remove()
	else
		gyro:clone().Parent =  player.Character.Torso
	end

	mouse.Icon = "rbxasset://textures\\ArrowCursor.png"

end

function onSelected(mouse)
	mouse.Icon = "rbxasset://textures\\ArrowCursor.png"
	mouse.Button1Down:connect(function() onButton1Down(mouse) end)
end

bin.Selected:connect(onSelected)

