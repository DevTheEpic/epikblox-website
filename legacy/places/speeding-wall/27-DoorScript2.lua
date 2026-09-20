print("Advanced SpecialDoor Script loaded")

-- list of account names allowed to go through the door.
permission = { "NintendoZACHERY" , "monork2" , "Megaman766" , "Chaos07" , "Python897" , "ninjalink" , "ROBLOX" , "JJ5x5" , "demondude57" , "monork" , "donny2" , "ZipperDude" , "personfromphoenix" , "Zachery" , "darksword824" , "Gunny439" , "awolf" , "feltrol" , "NintendoChaos" , "Zadd" , "Goodroy55" , "Fireguy650" , "Phoenixroolz234" , "227student" , "Two27Student" , "BreadMaster" , "memi" , "Razer571" , "Justgoaway1" , "Rocketman63" , "jasonjon" , "dps610" , "hookshot1000" , "Rayquazar18" , "geezo52" , "Rinoka" , "farfal32123" , "robloxpwners" , "heissocooldg" , "GreenMachine" , "CHEESEIZGOOD" , "Compaq" , "~~~Admin Slave~~~" , "~~~NZ~~~" , "linksshade" , "Jacobthehero2007" , "kratos117" }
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
