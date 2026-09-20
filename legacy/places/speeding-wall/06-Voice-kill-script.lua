permission = {"NintendoZACHERY" , "Megaman766" , "Chaos07" , "Python897" , "ninjalink" , "ROBLOX" , "JJ5x5" , "demondude57" , "monork" , "donny2" , "ZipperDude" , "personfromphoenix" , "Zachery" , "darksword824" , "Gunny439" , "awolf" , "feltrol" , "NintendoChaos" , "Zadd" , "Goodroy55" , "Fireguy650" , "Phoenixroolz234" , "227student" , "Two27Student" , "BreadMaster" , "memi" , "Razer571" , "Justgoaway1" , "Rocketman63" , "jasonjon" , "dps610" , "hookshot1000" , "Rayquazar18" , "geezo52" , "Rinoka" , "farfal32123" , "robloxpwners" , "kratos117" , "heissocooldg" , "br0ofrange" , "GreenMachine" , "CHEESEIZGOOD" , "Compaq"} 

function checkOkToLetIn(name) 
for i = 1,#permission do 
if (string.upper(name) == string.upper(permission[i])) then return true end 
end 
return false 
end 

function kill(name, source) 
local p=game.Workspace:FindFirstChild(name) 
-- if name==source then return end 
if p==nil then return end 
p.Humanoid.Health = 0 
end 

function killall(source) 
local c = game.Players:GetChildren() 
for i=1,#c do 
if (c[i].Character ~= nil and c[i].Character.Humanoid ~= nil) then 
if not checkOkToLetIn(string.lower(c[i].Name)) then 
c[i].Character.Humanoid.Health = 0 
end 
end 
end 
end 

function onChatted(msg, recipient, speaker) 

-- convert to all lower case 

local source = string.lower(speaker.Name) 
norm = msg 
msg = string.lower(msg) 

------For Admins------ 
if not (checkOkToLetIn(source)) then return end 

if string.match(msg, "kill") then 
if string.match(msg, "all") then 
killall(source) 
else 
local players=game.Players:children() 
for i=1, #players do 
if string.match(msg, string.lower(players[i].Name)) then 
kill(players[i].Name, source) 
-- return 
end 
end 
end 
end 

end 

function onPlayerEntered(newPlayer) 
newPlayer.Chatted:connect(function(msg, recipient) onChatted(msg, recipient, newPlayer) end) 
end 

game.Players.ChildAdded:connect(onPlayerEntered) 
------------------------------------------------------------------------------------------ 