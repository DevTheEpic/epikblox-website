--lookatabove's testing script

function onHit(hit)

		game.Lighting.TimeOfDay = "14:00:00"
end

script.Parent.Touched:connect(onHit)