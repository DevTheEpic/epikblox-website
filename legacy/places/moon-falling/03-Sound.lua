function onTouched(hit)
 script.Parent.Boom:play()
end

script.Parent.Touched:connect(onTouched)
