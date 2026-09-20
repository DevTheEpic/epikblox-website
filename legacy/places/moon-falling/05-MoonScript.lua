slowfall = script.Parent.Moon.BodyPosition
moon = script.Parent.Moon
cd = Instance.new("Hint")
cd.Parent = moon

while true do
cd.Text = "Disaster will strike when the moon hits.  Altitude: "..moon.Position.y..""
wait(0.1)
slowfall.position = Vector3.new(slowfall.position.x-0, slowfall.position.y-1, slowfall.position.z+0)
end 


--By BaronOBeefdip(EdduTheArdo)