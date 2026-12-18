/* Private 26.70 v3 survivor accelerator. All storage belongs to one nb_run.
 * The only mutable shared field after preparation is the lazy mine inventory. */
enum { UPPER_RAW_CAP=160, UPPER_MINE_CAP=512, UPPER_NETHER=634 };
typedef struct NBUpperLayout {
    int raw[13][2*UPPER_RAW_CAP], count[13];
    int pairs[3*256], np;
    Pos candidates[64];
    int boxes[64][4], nm;
    int mines[2*UPPER_MINE_CAP], mine_count, mines_ready;
} NBUpperLayout;

/* Export a build marker so an include-path error cannot silently time stock C. */
int nb_upper_version(void) { return 1; }

static NBUpperLayout *nb_upper_prepare(NBUpperLayout *u,const NBPolicy *p,
                                       const uint64_t *seeds,int n,const NBFixture *fixtures) {
    if(!SS_BEDROCK_2670 || !NB_DYNAMIC_PREFLIGHT || fixtures || !p->retention ||
       !p->dynamic || !p->dynamic_v2 || p->overworld_half!=1024 || p->nether_half!=512 ||
       p->mansion_rule!=NB_MANSION_RULE_GAME || p->goals[0]!=1 || p->flexible_mask ||
       n<64)return NULL;
    uint32_t low=(uint32_t)seeds[0];
    for(int i=1;i<n;i++)if((uint32_t)seeds[i]!=low)return NULL;

    /* ss_scan with viable_only=0 on this allowlist reads only the seed.
     * Trial Chambers use 48 bits. Stronghold discovery uses the seeded world. */
    SeedContext *ctx=calloc(1,sizeof(*ctx));
    if(!ctx)return NULL;
    ctx->seed=low;
    memset(u,0,sizeof(*u));
    StructureConfig cfg;
    if(!getStructureConfig(Fortress,MC_26_50,&cfg) || cfg.rngType!=BEDROCK_RANDOM)goto fallback;
    int d=UPPER_NETHER;
    u->np=ss_nether_raw_pair(ctx,-d,-d,d-1,d-1,u->pairs,256);
    if(u->np<0)goto fallback;
    int fort[512],bast[512],nf=0,nb=0;
    for(int i=0;i<u->np;i++){
        int *pair=u->pairs+3*i;
        int *row=pair[2]?fort+2*nf++:bast+2*nb++;
        row[0]=pair[0];row[1]=pair[1];
    }
    const int slots[]={0,12,4,5,2,1,3,7,8};
    for(size_t i=0;i<sizeof(slots)/sizeof(*slots);i++){
        int k=slots[i];
        if(!getStructureConfig(p->types[k],MC_26_50,&cfg) || cfg.rngType!=BEDROCK_RANDOM ||
           cfg.dim!=DIM_OVERWORLD || cfg.chunkRange>cfg.regionSize)goto fallback;
        int count=ss_scan(ctx,p->types[k],-2000,-2000,1999,1999,0,u->raw[k],UPPER_RAW_CAP);
        if(count<0)goto fallback;
        u->count[k]=count;
        if(k!=0)continue;
        if(count>64)goto fallback;
        /* With a goal of one, bounds_core is the enclosing box of the union
         * of each Mansion's clipped rectangles. Union their individual boxes
         * after the full-seed filter. Keep ALL starts for nb_pair inventory. */
        for(int m=0;m<count;m++){
            Pos pos={u->raw[0][2*m],u->raw[0][2*m+1]};
            int overlap=0;
            int ok=nb_dynamic_raw_bounds_core(fort,nf,bast,nb,p->nether_goal,p->bastion_goal,
                      u->boxes[u->nm],&pos,1,1,&overlap,p->overworld_half,p->nether_half);
            if(ok<0)goto fallback;
            if(ok && overlap)u->candidates[u->nm++]=pos;
        }
        if(!u->nm)break;
    }
    free(ctx);
    return u;
fallback:
    free(ctx);
    return NULL;
}

static int nb_upper_clip(const int *raw,int count,const int *b,int *out,int limit) {
    int n=0;
    for(int i=0;i<count;i++){
        Pos p={raw[2*i],raw[2*i+1]};
        if(!inside(p,b[0],b[1],b[2],b[3]))continue;
        if(out){out[2*n]=p.x;out[2*n+1]=p.z;}
        if(++n==limit)break;
    }
    return n;
}

#if defined(__x86_64__) && (defined(__clang__) || defined(__GNUC__))
/* Same MT recurrence as ss_second_third4. Interleave four independent
 * eight-lane streams to hide the recurrence's multiply latency. Only
 * advance to the third draw for chunks passing the second-draw gate. */
__attribute__((target("avx2")))
static int nb_upper_mines_avx2(uint32_t low,int *xz,int cap) {
    typedef uint32_t Block __attribute__((vector_size(128)));
    uint32_t world[3];
    ss_first3(low,world);
    uint32_t a=world[0]>>1,b=world[1]>>1;
    int n=0;
    for(int x=-125;x<125;x++)for(int z=-125;z<125;z+=32){
        Block v;
        for(int l=0;l<32;l++)v[l]=((uint32_t)x*a)^((uint32_t)(z+l)*b)^low;
        const uint32_t mul=UINT32_C(1812433253);
        Block u1=mul*(v^(v>>30))+1;
        Block u2=mul*(u1^(u1>>30))+2;
        Block u3=mul*(u2^(u2>>30))+3;
        v=u3;
        for(uint32_t i=4;i<=398;i++)v=mul*(v^(v>>30))+i;
        for(int l=0;l<32 && z+l<125;l++){
            uint32_t second=ss_temper(v[l]^ss_twist(u1[l],u2[l]));
            if((float)(second*(1.0/4294967296.0))>=0.004)continue;
            uint32_t next=mul*(v[l]^(v[l]>>30))+399;
            uint32_t third=ss_temper(next^ss_twist(u2[l],u3[l]));
            int zz=z+l;
            if(third%80>=(uint32_t)(abs(x)>abs(zz)?abs(x):abs(zz)))continue;
            if(n>=cap)return -2;
            xz[2*n]=x*16+8;xz[2*n+1]=zz*16+8;n++;
        }
    }
    return n;
}
#endif

int nb_upper_mines(SeedContext *ctx,int *xz,int cap) {
    if(!ctx || !xz || cap<1)return -1;
#if defined(__x86_64__) && (defined(__clang__) || defined(__GNUC__))
    if(__builtin_cpu_supports("avx2"))
        return nb_upper_mines_avx2((uint32_t)ctx->seed,xz,cap);
#endif
    return ss_mineshaft_inventory(ctx,-2000,-2000,1999,1999,xz,cap);
}

static int nb_upper_scan(NBWorker *w,int slot,const int *b) {
    NBUpperLayout *u=w->upper;
    if(b[0]>=-2000 && b[1]>=-2000 && b[2]<2000 && b[3]<2000){
        const int *raw=u->raw[slot];
        int n=u->count[slot];
        switch(slot){
        case 0: case 1: case 2: case 3: case 4: case 5: case 7: case 8: case 12: break;
#if defined(__GNUC__) || defined(__clang__)
        case 9:
            /* ss_mineshaft_query's vector path uses uint32_t throughout.
             * Avoid walking 62,500 chunks for batches that never reach it. */
#ifdef _OPENMP
            #pragma omp critical(nb_upper_mines)
#endif
            {
                if(!u->mines_ready){
                    u->mine_count=nb_upper_mines(w->ctx,u->mines,UPPER_MINE_CAP);
                    u->mines_ready=1;
                }
                raw=u->mines;n=u->mine_count;
            }
            break;
#endif
        default: n=-1;
        }
        if(n>=0 && n<=w->cap)return nb_upper_clip(raw,n,b,w->scratch,n);
    }
    return ss_scan(w->ctx,w->p->types[slot],b[0],b[1],b[2],b[3],0,w->scratch,w->cap);
}

static int nb_upper_nether(NBWorker *w,const int *b) {
    const NBUpperLayout *u=w->upper;
    int d=UPPER_NETHER;
    if(b[0]!=-d || b[1]!=-d || b[2]!=d-1 || b[3]!=d-1 || u->np>w->cap)
        return ss_nether_pair(w->ctx,b[0],b[1],b[2],b[3],w->scratch,w->flags,w->cap);
    memcpy(w->scratch,u->pairs,3*u->np*sizeof(int));
    for(int i=0;i<u->np;i++){
        const int *row=u->pairs+3*i;
        w->flags[i]=!!isViableStructurePos(row[2]?Fortress:Bastion,&w->ctx->nether,row[0],row[1],0);
    }
    return u->np;
}

static int nb_upper_preflight(NBWorker *w,int *box,Pos *dark,int *ndark) {
    const NBUpperLayout *u=w->upper;
    if(!u->nm)return 0;
    Generator *g=&w->ctx->overworld;
    applySeedPhase1_ShiftHumidity(g,DIM_OVERWORLD,w->ctx->seed);
    const BiomeNoise *bn=&g->bn;
    int temperature_ready=0,n=0;
    for(int i=0;i<u->nm;i++){
        Pos pos=u->candidates[i];
        int x=nb_mansion_quart(pos.x),z=nb_mansion_quart(pos.z);
        /* Same shifts and float-to-int rounding as isDarkForestPossible.
         * Phase 1 temperature initializes a separate field on first demand. */
        double px=x+sampleDoublePerlin(&bn->climate[NP_SHIFT],x,0,z)*4.0;
        double pz=z+sampleDoublePerlin(&bn->climate[NP_SHIFT],z,x,0)*4.0;
        float h=(float)sampleDoublePerlin(&bn->climate[NP_HUMIDITY],px,0,pz);
        if((int64_t)(10000.0F*h)<3000)continue;
        if(!temperature_ready){
            applySeedPhase1_Temperature(g,DIM_OVERWORLD,w->ctx->seed);
            temperature_ready=1;
        }
        float t=(float)sampleDoublePerlin(&bn->climate[NP_TEMPERATURE],px,0,pz);
        int64_t temp=(int64_t)(10000.0F*t);
        if(temp < -1500 || temp > 2000)continue;
        const int *b=u->boxes[i];
        if(!n)memcpy(box,b,4*sizeof(int));
        else for(int j=0;j<4;j++)if(j<2?b[j]<box[j]:b[j]>box[j])box[j]=b[j];
        dark[n++]=pos;
    }
    if(!n)return 0;
    /* The original pre-climate raw gate is redundant here: box is a
     * subset of that envelope. Each selected Mansion is inside its own box. */
    const int slots[]={12,6,4,5};
    for(int j=0;j<4;j++){
        int k=slots[j],goal=k==12?w->p->outpost_goal:w->p->goals[k];
        if(goal<=0)continue;
        if(k==6){
            int ok=nb_raw_atleast(w,w->p->types[k],box,goal);
            if(ok<0)return -3;
            if(!ok)return 0;
        } else if(nb_upper_clip(u->raw[k],u->count[k],box,NULL,goal)<goal)return 0;
    }
    *ndark=n;
    return 1;
}
