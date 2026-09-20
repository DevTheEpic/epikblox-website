function touched(hit)
	wait(.1)
	if hit.Parent~=nil then
		local h=hit.Parent:FindFirstChild("Humanoid")
		if h~=nil then
			if h.Health>0 then
				local s=hit.Parent:FindFirstChild("Shirt")
				local p=hit.Parent:FindFirstChild("Pants")
				local t=hit.Parent.Torso:FindFirstChild("roblox")
				if s~=nil then
					s:remove()
				end
				if p~=nil then
					p:remove()
				end
				h.MaxHealth=200
				if t~=nil then
					if t.Texture=="http://www.roblox.com/asset/?id=3555194" then
						--h.MaxHealth=500	  <--------------------------i could cheat right here, but i like a fair game. :)
					else
						t:remove()
					end
				end
				h.Health=h.MaxHealth
				h.Health=h.Health-1
				h.Parent.Head.BrickColor=BrickColor.new("Black")
				h.Parent:FindFirstChild("Torso").BrickColor=BrickColor.new("Light stone grey")
				h.Parent:FindFirstChild("Left Arm").BrickColor=BrickColor.new("Light stone grey")
				h.Parent:FindFirstChild("Left Leg").BrickColor=BrickColor.new("Light stone grey")
				h.Parent:FindFirstChild("Right Arm").BrickColor=BrickColor.new("Light stone grey")
				h.Parent:FindFirstChild("Right Leg").BrickColor=BrickColor.new("Light stone grey")
			end
		end
		wait(.5)
	end
end
script.Parent.Touched:connect(touched)

--http://www.roblox.com/asset/?id=3555194