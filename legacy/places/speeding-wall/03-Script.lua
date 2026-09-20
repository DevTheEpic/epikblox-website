local engine = script.Parent.Parent.Engine
local bodyforce = engine.BodyForce
local car = script.Parent.Parent



local debounce = false




function onTouched(hit)
	local humanoid = hit.Parent
	if humanoid~=nil and debounce == false then
		debounce = true
		
		script.Parent.BrickColor = BrickColor.new(21)

		
		
		wait(3)
		bodyforce.force = Vector3.new(-55000000,0,0)
		wait(100)
		bodyforce.force = Vector3.new(0,0,0)

			
	

		script.Parent.BrickColor = BrickColor.new(28)

		wait(1)
	
		

		debounce = false
	end
end


script.Parent.Touched:connect(onTouched)


