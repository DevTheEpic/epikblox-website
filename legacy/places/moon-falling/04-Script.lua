function onTouched(hit)
hit:BreakJoints()
end
script.Parent.Touched:connect(onTouched)