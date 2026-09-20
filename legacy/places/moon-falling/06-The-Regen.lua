model = script.Parent
messageText = "Regenerating Moon..."

message = Instance.new("Message")
message.Text = messageText
backup = model:clone()

while true do
	wait(200) --Or whatever time.

	message.Parent = game.Workspace
	model:remove()

	wait(2) 

	model = backup:clone()
	model.Parent = game.Workspace
	model:makeJoints()
	message.Parent = nil
end
