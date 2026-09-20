print("Advanced SpecialDoor Script loaded")

-- list of account names allowed to go through the door.
permission = { "NintendoZACHERY" , "~~~NZ~~~" }
Door = script.Parent

function checkOkToLetIn(name)
	for i = 1,#permission do
		-- convert strings to all upper case, otherwise we will let in 
		-- "Telamon" but not "telamon" or "tELAMON"
		if (string.upper(name) == string.upper(permission[i])) then return true end
	end
	return false
end

function onTouched(hit)
		print("Door Hit")
		local human = hit.Parent:findFirstChild("Humanoid")
		if (human ~= nil ) then
			-- a human has touched this door!
			print("Human touched door")
			-- test the human's name against the permission list
			if (checkOkToLetIn(human.Parent.Name)) then
				print("Human passed test")
				Door.Transparency = .5
				Door.CanCollide = false
				wait(7)
				Door.CanCollide = false
				Door.Transparency = .5
				else human.Health= 0
			end
		end

end

connection = Door.Touched:connect(onTouched)
