// Writes the archived custom form layout reference in reviews/client-polish-2026-11-30/legacy-economy-ui/town_ui.json. Run: node tools/town_ui_generate.mjs
// The markers, area tokens, footer tag and slot indices must match src/gameplay/ui/menu.ts;
// tests/gameplay/town_ui_test.ts checks that and validates every reference in the file.
// Coexistence: only server_form.long_form/custom_form are referenced (never redefined); no VCMC
// or Advancements element is named; unmarked and CUSTOMUI:BA titles keep the stock route.
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const PREFIX='§r§2§6',PREVIEW='§r§2§a§5§r',FOOTER_TAG='§r§2§7§r',FACT_TAG='§r§2§5§r';
const LAYOUTS={grid:'§r§2§6§a§r',list:'§r§2§6§b§r',confirm:'§r§2§6§c§r',modal:'§r§2§6§d§r',profile:'§r§2§6§e§r',hero:'§r§2§6§f§r'};
const AREAS={
 bank:['§r§2§9§a§r','textures/items/gold_ingot'],market:['§r§2§9§b§r','textures/items/emerald'],
 requests:['§r§2§9§c§r','textures/items/map_empty'],bounties:['§r§2§9§d§r','textures/items/compass_item'],
 grave:['§r§2§9§e§r','textures/blocks/chest_front'],teams:['§r§2§9§f§r','textures/items/paper'],
 profiles:['§r§2§9§1§r','textures/items/book_written'],crown:['§r§2§9§3§r','textures/items/gold_nugget'],
 arena:['§r§2§9§4§r','textures/items/gold_sword'],town:['§r§2§9§5§r','textures/items/book_normal'],
 claims:['§r§2§9§6§r','textures/items/map_filled'],
};
const SLOT={exit:0,previous:1,next:2,page:3,action:4,content:5};
const GRID_CARDS=6;
// Profile layout: stat cards and progress bars in fixed slots, then display-only rows.
const STAT_TAG='§r§2§8§r',BAR_TAG='§r§2§3';
const BAR_STEPS=Array.from({length:11},(_,k)=>`${BAR_TAG}§${'0123456789a'[k]}§r`);
const PROFILE_SLOT={stats:5,bars:8,rows:10},PROFILE_STATS=3,PROFILE_BARS=2;
// Hero layout: two secondary footer buttons, the art (texture of a display-only slot), then facts.
const ART_TAG='§r§2§4§r',HERO_SLOT={secondary:5,art:7,facts:8},HERO_SECONDARY=2;

// Palette from the approved mockups (STYLE.md colours by meaning).
const C={frame:[0.13,0.18,0.15],side:[0.15,0.22,0.17],bar:[0.16,0.27,0.2],gold:[0.76,0.63,0.36],rule:[0.3,0.38,0.3],
 button:[0.22,0.29,0.24],hover:[0.3,0.41,0.29],pressed:[0.35,0.43,0.31],primary:[0.3,0.43,0.24],danger:[0.42,0.2,0.17],
 text:[0.96,0.94,0.86],muted:[0.8,0.8,0.74]};

const has=text=>`(not ((#title_text - '${text}') = #title_text))`;
const lacks=text=>`((#title_text - '${text}') = #title_text)`;
const textHas=text=>`(not ((#form_button_text - '${text}') = #form_button_text))`;
const textLacks=text=>`((#form_button_text - '${text}') = #form_button_text)`;
const view=(source,target='#visible')=>({binding_type:'view',source_property_name:source,target_property_name:target});
const title=[{binding_name:'#title_text'}];
const item=name=>({binding_type:'collection',binding_collection_name:'form_buttons',binding_name:name});
const details={binding_type:'collection_details',binding_collection_name:'form_buttons'};
const image=(color,extra={})=>({type:'image',texture:'textures/ui/white',color,size:['100%','100%'],...extra});
// Visible header text: every marker and area token removed.
const stripped=[...Object.values(LAYOUTS),...Object.values(AREAS).map(([token])=>token)]
 .reduce((expr,token)=>`(${expr} - '${token}')`,'#title_text');
const contentRow=`((not (#form_button_text = '')) and ((#form_button_text - '${FOOTER_TAG}') = #form_button_text))`;
const profileRow=`((${contentRow} and ${textLacks(STAT_TAG)}) and ${textLacks(BAR_TAG)})`;
const listRow=`(${contentRow} and ${textLacks(FACT_TAG)})`;
const heroFact=`(${contentRow} and ${textLacks(ART_TAG)})`;
const barLabel=BAR_STEPS.reduce((expr,token)=>`(${expr} - '${token}')`,'#form_button_text');
const scrolling=content=>({
 type:'panel',size:['100%','100%'],controls:[{'scroll@common.scrolling_panel':{
  anchor_from:'top_left',anchor_to:'top_left',size:['100%','100%'],'$show_background':false,'$scrolling_content':content,
  '$scroll_size':[5,'100% - 4px'],'$scrolling_pane_size':['100% - 4px','100% - 2px'],'$scrolling_pane_offset':[2,0],'$scroll_bar_right_padding_size':[0,0]}}]});
const buttonStates=fill=>[
 {default:image(fill)},{hover:image(C.hover)},{pressed:image(C.pressed)},
 // Destructive buttons carry §c in their text (menu.ts buttonText); tint them.
 {danger:image(C.danger,{layer:1,bindings:[item('#form_button_text'),view("(not ((#form_button_text - '§c') = #form_button_text))")]})},
];
const pressable={
 type:'button',focus_enabled:true,default_control:'default',hover_control:'hover',pressed_control:'pressed',
 sound_name:'random.click',sound_volume:1,
 button_mappings:[
  {from_button_id:'button.menu_select',to_button_id:'button.form_button_click',mapping_type:'pressed'},
  {from_button_id:'button.menu_ok',to_button_id:'button.form_button_click',mapping_type:'focused'},
 ],
};
const frameInstance=(child,marker,size)=>({
 '$child_control':child,...(size?{size}:{}),bindings:[...title,view(has(marker))]});

const ui={
 namespace:'town_ui',
 // server_form.json points the factory's long_form here. Unmarked titles, Advancements
 // (CUSTOMUI:BA) and the review spike's preview keep their existing routes.
 action_router:{type:'panel',size:['100%','100%'],controls:[
  {'existing@server_form.long_form':{bindings:[...title,view(`((${lacks(PREVIEW)} and ${lacks('CUSTOMUI:BA')}) and ${lacks(PREFIX)})`)]}},
  {'preview@common_dialogs.main_panel_no_buttons':{size:[235,190],max_size:['95%','92%'],'$title_panel':'town_spike.title',
   '$title_size':['100% - 15px',14],'$title_max_size':['100% - 15px',14],'$text_name':'#title_text','$title_text_binding_type':'none',
   '$child_control':'server_form.long_form_panel',bindings:[...title,view(has(PREVIEW))]}},
  {'list@town_ui.frame':frameInstance('town_ui.list_body',LAYOUTS.list)},
  {'grid@town_ui.frame':frameInstance('town_ui.grid_body',LAYOUTS.grid)},
  {'confirm@town_ui.frame':frameInstance('town_ui.confirm_body',LAYOUTS.confirm,[360,200])},
  {'profile@town_ui.frame':frameInstance('town_ui.profile_body',LAYOUTS.profile)},
  {'hero@town_ui.frame':frameInstance('town_ui.hero_body',LAYOUTS.hero)},
 ]},
 modal_router:{type:'panel',size:['100%','100%'],controls:[
  {'existing@server_form.custom_form':{bindings:[...title,view(`(${lacks(PREVIEW)} and ${lacks(PREFIX)})`)]}},
  {'preview@common_dialogs.main_panel_no_buttons':{size:[235,190],max_size:['95%','92%'],'$title_panel':'town_spike.title',
   '$title_size':['100% - 15px',14],'$title_max_size':['100% - 15px',14],'$text_name':'#title_text','$title_text_binding_type':'none',
   '$child_control':'server_form.custom_form_panel',bindings:[...title,view(has(PREVIEW))]}},
  // Native text, number and dropdown controls inside our frame and header.
  {'modal@town_ui.frame':frameInstance('server_form.custom_form_panel',LAYOUTS.modal,[300,220])},
 ]},
 'frame@common_dialogs.main_panel_no_buttons':{
  size:[400,230],max_size:['95%','92%'],'$title_panel':'town_ui.header',
  '$title_size':['100% - 15px',18],'$title_max_size':['100% - 15px',18],
  '$text_name':'#title_text','$title_text_binding_type':'none','$child_control':'town_ui.list_body',
 },
 header:{type:'panel',size:['100%','100%'],controls:[
  {bar:image(C.bar)},
  {rule:image(C.gold,{size:['100%',1],anchor_from:'bottom_middle',anchor_to:'bottom_middle',layer:1})},
  {icons:{type:'panel',size:[14,14],anchor_from:'left_middle',anchor_to:'left_middle',offset:[3,0],layer:2,
   controls:Object.entries(AREAS).map(([key,[token,texture]])=>({[key]:{type:'image',texture,size:['100%','100%'],bindings:[...title,view(has(token))]}}))}},
  {label:{type:'label',layer:2,size:['100% - 24px','default'],anchor_from:'left_middle',anchor_to:'left_middle',offset:[20,0],
   text:'#text',color:C.text,shadow:true,bindings:[...title,view(stripped,'#text')]}},
 ]},
 // Side panel: #form_text (the helper's summary, or the stock body).
 summary:{type:'panel',size:['34%','100% - 26px'],anchor_from:'top_left',anchor_to:'top_left',controls:[
  {background:image(C.side)},
  {divider:image(C.rule,{size:[1,'100%'],anchor_from:'right_middle',anchor_to:'right_middle',layer:1})},
  {text:{...scrolling('town_ui.summary_text'),layer:2}},
 ]},
 summary_text:{type:'panel',size:['100%','100%c'],controls:[
  {label:{type:'label',size:['100% - 10px','default'],anchor_from:'top_left',anchor_to:'top_left',offset:[5,4],
   text:'#form_text',color:C.text,bindings:[{binding_name:'#form_text'}]}},
 ]},
 content:{type:'panel',size:['66% - 2px','100% - 26px'],anchor_from:'top_right',anchor_to:'top_right',focus_container:true},
 list_body:{type:'panel',size:['100%','100%'],controls:[
  {background:image(C.frame)},
  {'summary@town_ui.summary':{}},
  {'rows@town_ui.content':{controls:[{scroll:scrolling('town_ui.list_stack')}]}},
  {'footer@town_ui.footer':{}},
 ]},
 // Pressable rows, then display-only fact rows (FACT_TAG), in one scrolling column.
 list_stack:{type:'stack_panel',orientation:'vertical',size:['100%','100%c'],anchor_from:'top_left',anchor_to:'top_left',controls:[
  {'rows@town_ui.list_rows':{}},
  {'facts@town_ui.list_facts':{}},
 ]},
 list_facts:{type:'stack_panel',orientation:'vertical',size:['100%','100%c'],anchor_from:'top_left',anchor_to:'top_left',
  factory:{name:'buttons',control_name:'town_ui.list_fact'},collection_name:'form_buttons',
  bindings:[{binding_name:'#form_button_length',binding_name_override:'#collection_length'}]},
 list_fact:{type:'panel',size:['100%',24],bindings:[item('#form_button_text'),view(textHas(FACT_TAG))],controls:[
  {label:{type:'label',size:['100% - 8px','default'],anchor_from:'left_middle',anchor_to:'left_middle',offset:[4,0],
   text:'#text',color:C.text,bindings:[item('#form_button_text'),view(`(#form_button_text - '${FACT_TAG}')`,'#text')]}},
  {rule:image(C.rule,{size:['100%',1],anchor_from:'bottom_middle',anchor_to:'bottom_middle'})},
 ]},
 // One row per content button. Footer slots (tagged), fact rows and empty slots collapse.
 list_rows:{type:'stack_panel',orientation:'vertical',size:['100%','100%c'],anchor_from:'top_left',anchor_to:'top_left',
  factory:{name:'buttons',control_name:'town_ui.row'},collection_name:'form_buttons',
  bindings:[{binding_name:'#form_button_length',binding_name_override:'#collection_length'}]},
 row:{type:'panel',size:['100%',30],bindings:[item('#form_button_text'),view(listRow)],controls:[
  {'button@town_ui.row_button':{}},
 ]},
 row_button:{...pressable,size:['100%','100% - 3px'],anchor_from:'top_left',anchor_to:'top_left',clips_children:true,
  bindings:[details],controls:[
   ...buttonStates(C.button),
   {icon:{type:'image',layer:2,size:[16,16],anchor_from:'left_middle',anchor_to:'left_middle',offset:[5,0],
    bindings:[{...item('#form_button_texture'),binding_name_override:'#texture'},{...item('#form_button_texture_file_system'),binding_name_override:'#texture_file_system'}]}},
   {label:{type:'label',layer:2,size:['100% - 30px','default'],anchor_from:'left_middle',anchor_to:'left_middle',offset:[26,0],
    text:'#form_button_text',color:C.text,bindings:[item('#form_button_text')]}},
  ]},
 grid_body:{type:'panel',size:['100%','100%'],controls:[
  {background:image(C.frame)},
  {'summary@town_ui.summary':{}},
  {'cards@town_ui.content':{collection_name:'form_buttons',controls:[{rows:{type:'stack_panel',orientation:'vertical',size:['100% - 4px','100% - 4px'],offset:[2,2],
   anchor_from:'top_left',anchor_to:'top_left',controls:[0,1].map(r=>({[`row${r}`]:{type:'stack_panel',orientation:'horizontal',size:['100%','50%'],
    controls:[0,1,2].map(c=>({[`slot${r*3+c}`]:{type:'panel',size:['33.33%','100%'],controls:[
     {'card@town_ui.card':{collection_index:SLOT.content+r*3+c}}]}}))}}))}}]}},
  {'footer@town_ui.footer':{}},
 ]},
 // Grid card. Empty cells ('' text) are hidden, so they never take focus.
 card:{...pressable,size:['100% - 3px','100% - 3px'],clips_children:true,
  bindings:[details,item('#form_button_text'),view(`(not (#form_button_text = ''))`)],controls:[
   ...buttonStates(C.button),
   {icon:{type:'image',layer:2,size:[16,16],anchor_from:'top_middle',anchor_to:'top_middle',offset:[0,5],
    bindings:[{...item('#form_button_texture'),binding_name_override:'#texture'},{...item('#form_button_texture_file_system'),binding_name_override:'#texture_file_system'}]}},
   {label:{type:'label',layer:2,size:['100% - 6px','default'],max_size:['100% - 6px',22],anchor_from:'bottom_middle',anchor_to:'bottom_middle',offset:[0,-3],
    text_alignment:'center',text:'#form_button_text',color:C.text,bindings:[item('#form_button_text')]}},
  ]},
 confirm_body:{type:'panel',size:['100%','100%'],controls:[
  {background:image(C.frame)},
  {'summary@town_ui.summary':{}},
  {'facts@town_ui.content':{controls:[{scroll:scrolling('town_ui.fact_rows')}]}},
  {footer:{type:'panel',size:['100%',24],anchor_from:'bottom_left',anchor_to:'bottom_left',collection_name:'form_buttons',focus_container:true,controls:[
   {rule:image(C.rule,{size:['100%',1],anchor_from:'top_middle',anchor_to:'top_middle'})},
   // Confirm and Cancel sit at opposite ends so they can't be pressed by mistake.
   {'action@town_ui.footer_button':{collection_index:SLOT.action,'$fill':C.primary,anchor_from:'left_middle',anchor_to:'left_middle',offset:[3,1],default_focus_precedence:1}},
   {'exit@town_ui.footer_button':{collection_index:SLOT.exit,anchor_from:'right_middle',anchor_to:'right_middle',offset:[-3,1]}},
  ]}},
 ]},
 fact_rows:{type:'stack_panel',orientation:'vertical',size:['100%','100%c'],anchor_from:'top_left',anchor_to:'top_left',
  factory:{name:'buttons',control_name:'town_ui.fact_row'},collection_name:'form_buttons',
  bindings:[{binding_name:'#form_button_length',binding_name_override:'#collection_length'}]},
 // A fact is display only: a collection item with a label and no button.
 fact_row:{type:'panel',size:['100%',24],bindings:[item('#form_button_text'),view(contentRow)],controls:[
  {label:{type:'label',size:['100% - 8px','default'],anchor_from:'left_middle',anchor_to:'left_middle',offset:[4,0],
   text:'#form_button_text',color:C.text,bindings:[item('#form_button_text')]}},
  {rule:image(C.rule,{size:['100%',1],anchor_from:'bottom_middle',anchor_to:'bottom_middle'})},
 ]},
 // Shared footer: primary action then Back/Close on the left, page and paging on the right.
 footer:{type:'panel',size:['100%',24],anchor_from:'bottom_left',anchor_to:'bottom_left',collection_name:'form_buttons',focus_container:true,controls:[
  {rule:image(C.rule,{size:['100%',1],anchor_from:'top_middle',anchor_to:'top_middle'})},
  {left:{type:'stack_panel',orientation:'horizontal',size:['100%c',20],anchor_from:'left_middle',anchor_to:'left_middle',offset:[3,1],controls:[
   {'action@town_ui.footer_button':{collection_index:SLOT.action,'$fill':C.primary}},
   {gap:{type:'panel',size:[4,20]}},
   {'exit@town_ui.footer_button':{collection_index:SLOT.exit}},
  ]}},
  {right:{type:'stack_panel',orientation:'horizontal',size:['100%c',20],anchor_from:'right_middle',anchor_to:'right_middle',offset:[-3,1],controls:[
   {'page@town_ui.footer_label':{collection_index:SLOT.page}},
   {gap:{type:'panel',size:[4,20]}},
   {'previous@town_ui.footer_button':{collection_index:SLOT.previous}},
   {gap2:{type:'panel',size:[4,20]}},
   {'next@town_ui.footer_button':{collection_index:SLOT.next}},
  ]}},
 ]},
 footer_button:{...pressable,size:[78,20],'$fill|default':C.button,
  bindings:[details,item('#form_button_text'),view(`(not (#form_button_text = ''))`)],controls:[
   ...buttonStates('$fill'),
   {label:{type:'label',layer:2,size:['100% - 6px','default'],anchor_from:'center',anchor_to:'center',text_alignment:'center',
    text:'#text',color:C.text,bindings:[item('#form_button_text'),view(`(#form_button_text - '${FOOTER_TAG}')`,'#text')]}},
  ]},
 // Profile: stat cards, progress bars and the trophy case rows (player.png / teamprofile.png).
 profile_body:{type:'panel',size:['100%','100%'],controls:[
  {background:image(C.frame)},
  {'summary@town_ui.summary':{}},
  {'details@town_ui.content':{collection_name:'form_buttons',controls:[{stack:{type:'stack_panel',orientation:'vertical',
   size:['100% - 6px','100% - 4px'],offset:[3,2],anchor_from:'top_left',anchor_to:'top_left',controls:[
    {stats:{type:'stack_panel',orientation:'horizontal',size:['100%',30],
     controls:Array.from({length:PROFILE_STATS},(_,i)=>({[`slot${i}`]:{type:'panel',size:['33.33%','100%'],controls:[
      {'stat@town_ui.stat_card':{collection_index:PROFILE_SLOT.stats+i}}]}}))}},
    {gap:{type:'panel',size:['100%',3]}},
    ...Array.from({length:PROFILE_BARS},(_,i)=>({[`bar${i}`]:{type:'panel',size:['100%',17],controls:[
     {'bar@town_ui.progress_bar':{collection_index:PROFILE_SLOT.bars+i}}]}})),
    {rows:{type:'panel',size:['100%','fill'],controls:[{scroll:scrolling('town_ui.profile_rows')}]}},
   ]}}]}},
  {'footer@town_ui.footer':{}},
 ]},
 // Stat card: muted label over the value. Empty slots ('') are hidden.
 stat_card:{type:'panel',size:['100% - 3px','100%'],bindings:[item('#form_button_text'),view(`(not (#form_button_text = ''))`)],controls:[
  {background:image(C.button)},
  {label:{type:'label',layer:1,size:['100% - 8px','default'],anchor_from:'left_middle',anchor_to:'left_middle',offset:[4,0],
   text:'#text',color:C.text,bindings:[item('#form_button_text'),view(`(#form_button_text - '${STAT_TAG}')`,'#text')]}},
 ]},
 // Progress bar: "Label · 9 / 16" over a track; the tag picks the fill in tenths.
 progress_bar:{type:'panel',size:['100%','100%'],bindings:[item('#form_button_text'),view(`(not (#form_button_text = ''))`)],controls:[
  {label:{type:'label',size:['100%',10],anchor_from:'top_left',anchor_to:'top_left',text:'#text',color:C.muted,
   bindings:[item('#form_button_text'),view(barLabel,'#text')]}},
  {track:image(C.side,{size:['100%',4],anchor_from:'bottom_left',anchor_to:'bottom_left',offset:[0,-2]})},
  ...BAR_STEPS.slice(1).map((token,i)=>({[`fill${i+1}`]:image(C.gold,{size:[`${(i+1)*10}%`,4],anchor_from:'bottom_left',anchor_to:'bottom_left',
   offset:[0,-2],layer:1,bindings:[item('#form_button_text'),view(textHas(token))]})})),
 ]},
 profile_rows:{type:'stack_panel',orientation:'vertical',size:['100%','100%c'],anchor_from:'top_left',anchor_to:'top_left',
  factory:{name:'buttons',control_name:'town_ui.profile_row'},collection_name:'form_buttons',
  bindings:[{binding_name:'#form_button_length',binding_name_override:'#collection_length'}]},
 // Trophy case and detail rows: display only, no button. Footer, stat and bar slots are skipped.
 profile_row:{type:'panel',size:['100%',12],bindings:[item('#form_button_text'),view(profileRow)],controls:[
  {label:{type:'label',size:['100%','default'],anchor_from:'left_middle',anchor_to:'left_middle',
   text:'#form_button_text',color:C.text,bindings:[item('#form_button_text')]}},
 ]},
 // Hero (auction_c / lottery confirm): large art over the summary, facts on the right.
 hero_body:{type:'panel',size:['100%','100%'],controls:[
  {background:image(C.frame)},
  {side:{type:'panel',size:['38%','100% - 26px'],anchor_from:'top_left',anchor_to:'top_left',collection_name:'form_buttons',controls:[
   {background:image(C.side)},
   {divider:image(C.rule,{size:[1,'100%'],anchor_from:'right_middle',anchor_to:'right_middle',layer:1})},
   {'art@town_ui.hero_art':{collection_index:HERO_SLOT.art,anchor_from:'top_middle',anchor_to:'top_middle',offset:[0,6]}},
   {text:{type:'panel',size:['100%','100% - 62px'],anchor_from:'bottom_left',anchor_to:'bottom_left',layer:2,controls:[{scroll:scrolling('town_ui.summary_text')}]}},
  ]}},
  {'facts@town_ui.content':{size:['62% - 2px','100% - 26px'],controls:[{scroll:scrolling('town_ui.hero_facts')}]}},
  {'footer@town_ui.hero_footer':{}},
 ]},
 // The art slot's icon is the picture; its tagged text is never shown.
 hero_art:{type:'panel',size:[52,52],layer:2,bindings:[item('#form_button_text'),view(`(not (#form_button_text = ''))`)],controls:[
  {frame:image(C.gold)},
  {inner:image(C.frame,{size:[48,48],layer:1})},
  {icon:{type:'image',layer:2,size:[40,40],
   bindings:[{...item('#form_button_texture'),binding_name_override:'#texture'},{...item('#form_button_texture_file_system'),binding_name_override:'#texture_file_system'}]}},
 ]},
 hero_facts:{type:'stack_panel',orientation:'vertical',size:['100%','100%c'],anchor_from:'top_left',anchor_to:'top_left',
  factory:{name:'buttons',control_name:'town_ui.hero_fact'},collection_name:'form_buttons',
  bindings:[{binding_name:'#form_button_length',binding_name_override:'#collection_length'}]},
 hero_fact:{type:'panel',size:['100%',24],bindings:[item('#form_button_text'),view(heroFact)],controls:[
  {label:{type:'label',size:['100% - 8px','default'],anchor_from:'left_middle',anchor_to:'left_middle',offset:[4,0],
   text:'#form_button_text',color:C.text,bindings:[item('#form_button_text')]}},
  {rule:image(C.rule,{size:['100%',1],anchor_from:'bottom_middle',anchor_to:'bottom_middle'})},
 ]},
 // Primary action and up to two secondary buttons on the left; Back/Close/Cancel on the right.
 hero_footer:{type:'panel',size:['100%',24],anchor_from:'bottom_left',anchor_to:'bottom_left',collection_name:'form_buttons',focus_container:true,controls:[
  {rule:image(C.rule,{size:['100%',1],anchor_from:'top_middle',anchor_to:'top_middle'})},
  {left:{type:'stack_panel',orientation:'horizontal',size:['100%c',20],anchor_from:'left_middle',anchor_to:'left_middle',offset:[3,1],controls:[
   {'action@town_ui.footer_button':{collection_index:SLOT.action,'$fill':C.primary,default_focus_precedence:1}},
   ...Array.from({length:HERO_SECONDARY},(_,i)=>[{[`gap${i}`]:{type:'panel',size:[4,20]}},{[`secondary${i}@town_ui.footer_button`]:{collection_index:HERO_SLOT.secondary+i}}]).flat(),
  ]}},
  {'exit@town_ui.footer_button':{collection_index:SLOT.exit,anchor_from:'right_middle',anchor_to:'right_middle',offset:[-3,1]}},
 ]},
 footer_label:{type:'label',size:[64,10],text_alignment:'right',text:'#text',color:C.muted,
  bindings:[item('#form_button_text'),view(`(not (#form_button_text = ''))`),view(`(#form_button_text - '${FOOTER_TAG}')`,'#text')]},
};

// Run directly to write the file; --check verifies it and prints the constants for the test.
if(process.argv[1]===fileURLToPath(import.meta.url)){
 const target=resolve(root,'../../reviews/client-polish-2026-11-30/legacy-economy-ui/town_ui.json'),text=JSON.stringify(ui,null,2)+'\n';
 if(process.argv.includes('--check')){
  if(readFileSync(target,'utf8')!==text){console.error('Archived town_ui.json differs from tools/town_ui_generate.mjs; regenerate it');process.exit(1);}
  console.log(JSON.stringify({FACT_TAG,ART_TAG,HERO_SLOT,HERO_SECONDARY,STAT_TAG,BAR_TAG,BAR_STEPS,PROFILE_SLOT,PROFILE_STATS,PROFILE_BARS,LAYOUTS,AREAS:Object.fromEntries(Object.entries(AREAS).map(([k,[token,icon]])=>[k,{token,icon}])),FOOTER_TAG,SLOT,GRID_CARDS,PREFIX,PREVIEW}));
 }else{writeFileSync(target,text);console.log('Wrote ../../reviews/client-polish-2026-11-30/legacy-economy-ui/town_ui.json');}
}
