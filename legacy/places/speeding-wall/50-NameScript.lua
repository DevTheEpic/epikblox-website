--	~~~NZ~~~

function onTouch(part) 

local human = part.Parent:findFirstChild("Humanoid") 
if (human == nil) then return end 

human.Parent.Name= "~~~Admin Slave~~~" --Change ~~~NZ~~~ to whatever name u want

end 

script.Parent.Touched:connect(onTouch) 
