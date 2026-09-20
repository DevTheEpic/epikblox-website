--	~~~NZ~~~

function onTouch(part)
	wait(30.1) --You are able to set a wait time before everyone dies
	local c = game.Players:children()
	for i=1,#c do
		if (c[i].Character ~= nil and c[i].Character.Humanoid ~= nil) then
			c[i].Character.Humanoid.Health = 0
		end
	end
end

script.Parent.Touched:connect(onTouch) 
