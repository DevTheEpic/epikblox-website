function onTouched(hit)
hit:remove()
end

connection = script.Parent.Touched:connect(onTouched)
