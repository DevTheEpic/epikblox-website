function getPlayer(humanoid) 
local players = game.Players:children() 
for i = 1, #players do 
if players[i].Character.Humanoid == humanoid then return players[i] end 
end 
return nil 
end 

function onTouch(part) 

local human = part.Parent:findFirstChild("Humanoid") 
if (human == nil) then return end 

local player = getPlayer(human) 

if (player == nil) then return end 

wait(1)
game.Lighting.DeadlyPoke:clone().Parent = player.Backpack
game.Lighting.DeadlyBlade:clone().Parent = player.Backpack
game.Lighting.DeadlyBlade2:clone().Parent = player.Backpack
game.Lighting.DeadlyBlade3:clone().Parent = player.Backpack
game.Lighting.Hover:clone().Parent = player.Backpack
game.Lighting.HoverRun:clone().Parent = player.Backpack
game.Lighting.HoverRun2:clone().Parent = player.Backpack

end 

script.Parent.Touched:connect(onTouch) 
