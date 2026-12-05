package main

import (
	"encoding/json"
	"fmt"
	"github.com/go-gl/mathgl/mgl32"
	"github.com/sandertv/gophertunnel/minecraft"
	"github.com/sandertv/gophertunnel/minecraft/protocol"
	"github.com/sandertv/gophertunnel/minecraft/protocol/login"
	"github.com/sandertv/gophertunnel/minecraft/protocol/packet"
	"log"
	"math"
	"strings"
	"time"
)

type click struct{ X, Y, Z, Slot int32 }

func main() {
	dial := minecraft.Dialer{DisablePortFollowing: true, IdentityData: login.IdentityData{DisplayName: "CacheTestClient"}}
	var c *minecraft.Conn
	var err error
	for i := 0; i < 12; i++ {
		c, err = dial.DialTimeout("nethernet", "http://127.0.0.1:19132", 20*time.Second)
		if err == nil {
			break
		}
		log.Println(err)
		time.Sleep(time.Second)
	}
	if err != nil {
		log.Fatal(err)
	}
	defer c.Close()
	if err = c.DoSpawnTimeout(35 * time.Second); err != nil {
		log.Fatal(err)
	}
	log.Println("Spawned in disposable world")
	id := c.GameData().EntityRuntimeID
	pos := c.GameData().PlayerPosition
	input := make(chan packet.Packet, 64)
	go func() {
		defer close(input)
		for {
			p, e := c.ReadPacket()
			if e != nil {
				log.Println(e)
				return
			}
			input <- p
		}
	}()
	blocks := map[protocol.BlockPos]uint32{}
	hotbar := map[uint32]protocol.ItemInstance{}
	ticker := time.NewTicker(50 * time.Millisecond)
	defer ticker.Stop()
	var tick uint64
	var pending *click
	var requestTick uint64
	var teleport bool
	var pitch, yaw float32
	for {
		select {
		case p, ok := <-input:
			if !ok {
				return
			}
			switch v := p.(type) {
			case *packet.MovePlayer:
				if v.EntityRuntimeID == id {
					pos = v.Position
					log.Println("Server position", pos)
					teleport = true
				}
			case *packet.MobEquipment:
				if v.EntityRuntimeID == id && v.WindowID == 0 && v.HotBarSlot < 9 && v.NewItem.Stack.Count > 0 {
					hotbar[uint32(v.HotBarSlot)] = v.NewItem
					log.Println("Equipped", v.HotBarSlot, v.NewItem.Stack.Count)
				}
			case *packet.InventoryContent:
				log.Println("Inventory content", v.WindowID, len(v.Content))
				if v.WindowID == 0 {
					for i, item := range v.Content {
						hotbar[uint32(i)] = item
					}
				}
			case *packet.InventorySlot:
				log.Println("Slot update", v.WindowID, v.Slot, v.NewItem.Stack.Count)
				if v.WindowID == 0 {
					hotbar[v.Slot] = v.NewItem
				}
			case *packet.UpdateBlock:
				if v.Layer == 0 {
					blocks[v.Position] = v.NewBlockRuntimeID
				}
			case *packet.ContainerOpen:
				if err := c.WritePacket(&packet.ContainerClose{WindowID: v.WindowID, ContainerType: v.ContainerType}); err != nil {
					log.Fatal(err)
				}
			case *packet.Text:
				message := v.Message
				var object struct{ RawText []struct{ Text string } }
				if json.Unmarshal([]byte(message), &object) == nil && len(object.RawText) > 0 {
					message = object.RawText[0].Text
				}
				if i := strings.Index(message, "QUALIFICATION_CLICK "); i >= 0 {
					raw := message[i+len("QUALIFICATION_CLICK "):]
					log.Printf("Received use request %q", raw)
					var action click
					if err := json.Unmarshal([]byte(raw), &action); err != nil {
						log.Fatal(err)
					}
					pending = &action
					requestTick = tick
					if hotbar[uint32(action.Slot)].Stack.Count == 0 {
						if err := c.WritePacket(&packet.Interact{ActionType: packet.InteractActionOpenInventory, TargetEntityRuntimeID: id}); err != nil {
							log.Fatal(err)
						}
					}
				}
			}
		case <-ticker.C:
			tick++
			f := protocol.NewInputFlags(packet.InputFlagCount)
			if teleport {
				f.Set(packet.InputFlagHandledTeleport)
				teleport = false
			}
			pk := &packet.PlayerAuthInput{Position: pos, Tick: tick, InputMode: packet.InputModeMouse, PlayMode: packet.PlayModeNormal, InteractionModel: packet.InteractionModelCrosshair}
			if a := pending; a != nil {
				point := protocol.BlockPos{a.X, a.Y, a.Z}
				block, seen := blocks[point]
				held := hotbar[uint32(a.Slot)]
				if tick == requestTick+10 {
					log.Println("Input state", point, "block", block, "known", seen, "held", held.Stack.Count, "at", pos)
				}
				if (seen || tick > requestTick+16) && held.Stack.Count > 0 {
					dx, dy, dz := float64(a.X)+.5-float64(pos[0]), float64(a.Y)+1-float64(pos[1]), float64(a.Z)+.5-float64(pos[2])
					yaw = float32(-math.Atan2(dx, dz) * 180 / math.Pi)
					pitch = float32(-math.Atan2(dy, math.Hypot(dx, dz)) * 180 / math.Pi)
					f.Set(packet.InputFlagStartUsingItem)
					interaction := &protocol.UseItemTransactionData{ActionType: protocol.UseItemActionClickBlock, TriggerType: protocol.TriggerTypePlayerInput, BlockPosition: point, BlockFace: 1, HotBarSlot: a.Slot, HeldItem: held, Position: pos, ClickedPosition: mgl32.Vec3{.5, 1, .5}, BlockRuntimeID: block}
					if err := c.WritePacket(&packet.InventoryTransaction{TransactionData: interaction}); err != nil {
						log.Fatal(err)
					}
					fmt.Println("Clicked", point, "with hotbar", a.Slot)
					pending = nil
				}
			}
			pk.InputData = f
			pk.Pitch = pitch
			pk.Yaw = yaw
			pk.HeadYaw = yaw
			pk.InteractPitch = pitch
			pk.InteractYaw = yaw
			if err := c.WritePacket(pk); err != nil {
				log.Fatal(err)
			}
		}
	}
}
