wait(0.1) 
function Leap() 
torso.Velocity=Vector3.new(torso.Velocity.x*2,125,torso.Velocity.z*2) 
wait(0.5) 
end 

if script.Parent:findFirstChild("Humanoid") then 
hum=script.Parent:findFirstChild("Humanoid") 
torso=script.Parent:findFirstChild("Torso") 
hum.Jumping:connect(Leap) 
end 

