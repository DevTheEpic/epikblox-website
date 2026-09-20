function onTouched(part)
	if part.Parent ~= nil then
		local h = part.Parent:findFirstChild("Humanoid")
			if h~=nil then
					if touch~=1 then
						touch=1
						wait(0.1)
						local place=game.Players:findFirstChild(part.Parent.Name)
						if place~=nil then
							place:remove()
						end
						touch=0
					end
				
			end
	end
end

script.Parent.Touched:connect(onTouched)