z = script.Mesh --change mesh to what ever the mesh is called

function onTouched(part) 
z = z:clone() 
z.Parent = part  
end 
script.Parent.Touched:connect(onTouched) 