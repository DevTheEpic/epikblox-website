print("wfmp's Chatterbox")

local debounce = false


function onHit(hit)
	local human = hit.Parent:findFirstChild("Humanoid")
	if (human ~= nil) and debounce == false then

                debounce = true

		local message = Instance.new("Message")
		message.Text = "1.ur crazy enough to come here"
		message.Parent = game.Players:playerFromCharacter(hit.Parent)
		wait(3)
		message.Text = "or 2.u were getting away from noobs"
		wait(3)
		message.Text = "well here are some choices"
		wait(3)
		message.Text = "the blue button is wep.s"
		wait(3)
		message.Text = "the red is a telepoter"
		wait(3)
		message.Text = "so ya hope u enjoy ^_^"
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
		message:remove()

                debounce = false
	end
end

script.Parent.Touched:connect(onHit)