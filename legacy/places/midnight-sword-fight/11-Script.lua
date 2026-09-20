function onTouched(part)
	if part.Parent ~= nil then
		local h = part.Parent:findFirstChild("Humanoid")
			if h~=nil then
					local door=script.Parent
					door.Transparency=0.1
					wait(.1)
					door.Transparency=0.2
					wait(.1)
					door.Transparency=0.3
					wait(.1)
					door.Transparency=0.4
					wait(.1)
					door.Transparency=0.5
					wait(.1)
					door.Transparency=0.6
					wait(.1)
					door.Transparency=0.7
					wait(.1)
					door.Transparency=0.8
					wait(.1)
					door.Transparency=0.9
					wait(.1)
					door.Transparency=1
					wait(.1)
					door.CanCollide=false
					wait(2)
					door.Transparency=0
					door.CanCollide=true
					wait(.1)
			end
	end
end

script.Parent.Touched:connect(onTouched)
