Door = script.Parent.ButtonDoor3
Button = script.Parent.Button1

function onTouched(hit)
	
		print("Door Hit")
		Door.Transparency = 0.8
		Door.CanCollide = true

end

connection = Button.Touched:connect(onTouched)
