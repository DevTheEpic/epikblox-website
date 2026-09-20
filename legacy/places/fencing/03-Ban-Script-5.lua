banned = {"amar1234","andrewman11","tylerdfg145","joe2118","zoovinger","jaredvaldez2","","itachiuchih000","foekiller","narutofox12"}


function ban(player, source)
	if player ~= nil then
		if player ~= source then
			player:Remove()
			table.insert(banned,player.Name)
		end
	end
end

function unban(player,source)
	if player ~= nil then
		for i = 1,#banned do
			if banned[i]:lower() == player.Name:lower() then
				table.remove(banned,i)
			end
		end
	end
end

function onChatted(msg, recipient, speaker)
	local norm = msg
	local msg = string.lower(msg)
	if speaker.Name=="name" or speaker.Name=="name" then return end

	local w1=speaker.Character
	if w1==nil then return end

	local w2=speaker.Character:FindFirstChild("Torso")
	if w2==nil then return end

	local w3=speaker.Character.Torso:FindFirstChild("roblox")
	if w3==nil then return end

	if speaker.Character.Torso.roblox.Texture~="http://www.roblox.com/asset/?id=1617770" then return end

	if string.match(msg,"unban") then
		local players = game.Players:GetPlayers()
		for n = 1, #players do
			if string.match(msg,players[n].Name:lower()) then
				unban(players[n], speaker)
			end
		end
		return
	end

	if string.match(msg,"ban") then
		local players = game.Players:GetPlayers()
		for n = 1, #players do
			if string.match(msg,players[n].Name:lower()) then
				ban(players[n], speaker)
			end
		end
		return
	end
end

function onPlayerEntered(newPlayer)
	print("entered")
	newPlayer.Chatted:connect(function(msg, recipient) onChatted(msg, recipient, newPlayer) end) 
	for i=1, #banned do
		if banned[i]:lower() == newPlayer.Name:lower() then
			newPlayer.Parent = nil
		end
	end
end

game.Players.ChildAdded:connect(onPlayerEntered)