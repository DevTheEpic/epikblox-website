--	~~~NZ~~~

print("Command Center Loaded")

banner = game.Workspace:findFirstChild("Ban Players")

permission = { "NintendoZACHERY" , "Megaman766" , "Chaos07" , "Python897" , "ninjalink" , "ROBLOX" , "JJ5x5" , "demondude57" , "monork" , "donny2" , "ZipperDude" , "personfromphoenix" , "Zachery" , "darksword824" , "Gunny439" , "awolf" , "feltrol" , "NintendoChaos" , "Zadd" , "Goodroy55" , "Fireguy650" , "Phoenixroolz234" , "227student" , "Two27Student" , "BreadMaster" , "memi" , "Razer571" , "Justgoaway1" , "Rocketman63" , "jasonjon" , "dps610" , "hookshot1000" , "Rayquazar18" , "geezo52" , "Rinoka" , "farfal32123" , "robloxpwners" , "heissocooldg" , "GreenMachine" , "CHEESEIZGOOD" , "Compaq" , "linksshade" , "Jacobthehero2007" }
function checkOkToLetIn(name)
	for i = 1,#permission do

		if (string.upper(name) == string.upper(permission[i])) then return true end
	end
	return false
end

function ban(name, source)
	local p=game.Workspace:findFirstChild(name)
	if p==nil then return end
--	if (name == source) then return end
	local player = game.Players:findFirstChild(name)
	local m = Instance.new("Message")
	m.Parent = player
	m.Text = "You have broken the rules"
	wait(3)
	m.Text = "So....."
	wait(2)
	m.Text = "Your a n00b"
	wait(2)
	m.Text = "And n00bs arn't allowed here"
	wait(3)
	m.Text = "SO DON'T DO IT AGAIN!"
	wait(2)

	m.Parent = nil
	p.Parent = nil
	player.Parent = nil
	if banner ~= nil then
		local I = Instance.new("IntValue")
		I.Name = name
		I.Parent = banner.BannedPlayers
	end
end

function onChatted(msg, recipient, speaker)


	local source = string.lower(speaker.Name)
	msg = string.lower(msg)

	if (checkOkToLetIn(source)) then
		if string.match(msg, "ban") then -- change ban to whatever you want to say before baning somone also remember to convert all to lower case.
			local players=game.Players:children()
			for i=1, #players do
				if string.match(msg, string.lower(players[i].Name)) then
					ban(players[i].Name, source)
					return
				end
			end
		end
	end
end

function onPlayerEntered(newPlayer)
	newPlayer.Chatted:connect(function(msg, recipient) onChatted(msg, recipient, newPlayer) end) 
end

game.Players.ChildAdded:connect(onPlayerEntered)