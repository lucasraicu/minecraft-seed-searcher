summon pntmc:ambient_watch ~ ~ ~
gamerule sendcommandfeedback false
execute as @e[type=pntmc:ambient_watch,r=8,c=1] at @s run teleport @s ~ ~ ~ facing @p
gamerule sendcommandfeedback true
event entity @s pntmc:despawn
