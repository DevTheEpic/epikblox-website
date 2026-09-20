print("wfmp's Chatterbox")

local debounce = false


function onHit(hit)
	local human = hit.Parent:findFirstChild("Humanoid")
	if (human ~= nil) and debounce == false then

                debounce = true

		local message = Instance.new("Message")
		message.Text = "When you leve this room..."
		message.Parent = game.Players:playerFromCharacter(hit.Parent)
		wait(3)
		message.Text = "you can go through the admin door"
		wait(3)
		message.Text = "but its only until you die."
		wait(3)
		message.Text = "so be carful."
		wait(3)
		message.Text = ""
		wait(0)
		message.Text = ""
		wait(0)
		message.Text = ""
		wait(0)
		message.Text = ""
		wait(0)
		message.Text = ""
		wait(0)
		message.Text = ""
		wait(0)
		message.Text = ""
		wait(0)
		message.Text = ""
		wait(0)
		message.Text = ""
		wait(0)
		message.Text = ""
		wait(0)
		message.Text = ""
		wait(0)
		message:remove()
		Enabled = false
		wait(3)
		Enabled = true

                debounce = false
	end
end

script.Parent.Touched:connect(onHit)