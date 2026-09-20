function onTouch(part) 
local human = part.Parent:findFirstChild("Humanoid") 
if human ~= nil then 
wait(0)
part.Parent:findFirstChild("Head").Anchored = true
part.Parent:findFirstChild("Torso").Anchored = true
part.Parent:findFirstChild("Left Arm").Anchored = true
part.Parent:findFirstChild("Right Arm").Anchored = true
part.Parent:findFirstChild("Left Leg").Anchored = true
part.Parent:findFirstChild("Right Leg").Anchored = true
end
end 
script.Parent.Touched:connect(onTouch) 
