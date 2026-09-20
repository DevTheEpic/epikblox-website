-- ====================================================================================
-- = Regeneration Script
-- ====================================================================================
-- = NOTES: Used to regenerate pre-defined models. Great for scenery recreation during Online Play
-- = 
-- = Based on code provided by the ROBLOX team. Please see the ROBLOX Wiki for original code
-- ====================================================================================

model = game.Workspace.DoomSpire			-- Create a Model Object based on the set Model
messageText = "Rebuilding 'The Doom Spire'..."	-- Set message string

message = Instance.new("Message")			-- Create a new Message Object
message.Text = messageText					-- Set the text in the Message Object to our messageText string
backup = model:clone()						-- Create a copy of the Model Object

while true do								-- Start a Loop

	wait(200)								-- regenerate this model every 3 Minuts (90 seconds)

	print("20 Seconds remaining until DoomSpire is regenerated!")
	wait(20)

	print("Beginning DoomSpire Regeneration now...")

	message.Parent = game.Workspace		-- Set the grapghics layer for the message to be displayed on
	model:remove()						-- Delete the original Model

	wait(2) 								-- display regen message for 2 second

	model = backup:clone()					-- Set the Model Object to our copy
	model.Parent = game.Workspace			-- Set the Parent for the Object Model
	model:makeJoints()						-- not sure
	message.Parent = nil					-- also not sure

end										-- End our Loop