l = game:service("Lighting") 

while true do 
-- increment the time of day and then wait for a while 
l:SetMinutesAfterMidnight(l:GetMinutesAfterMidnight()+1) 
wait(.1)
end 