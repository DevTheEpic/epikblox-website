print("One Way Door Script Loaded")

Door = script.Parent.ButtonDoor3
Button = script.Parent.Button2

function onTouched(hit)
	
		print("Door Hit")
		Door.Transparency = 1
		Door.CanCollide = false

end

connection = Button.Touched:connect(onTouched)


