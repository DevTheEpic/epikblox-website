Door = script.Parent.ButtonDoor
Button = script.Parent.Button1

function onTouched(hit)
	
		print("Door Hit")
		Door.Transparency = 0.7
		Door.CanCollide = true

end

connection = Button.Touched:connect(onTouched)
