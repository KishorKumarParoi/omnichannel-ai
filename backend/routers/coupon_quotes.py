# -*- coding: utf-8 -*-
# ==============================================================================
# 🛡️ PROTECTED BY LEARN-WITH-KKP ENTERPRISE AI GUARD
# Copyright (c) 2026 Kishor Kumar Paroi (Learn-with-KKP). All Rights Reserved.
# Proprietary & Confidential.
# Unauthorized reproduction, decompilation, redistribution, reverse engineering,
# or commercial exploitation is strictly prohibited under international copyright laws.
# ==============================================================================
import os as _o, sys as _s, zlib as _z, base64 as _b, hashlib as _h

_k = _o.getenv("KKP_ENTERPRISE_LICENSE_KEY", "").strip()
if not _k:
    _s.stderr.write(
        "\n"
        "================================================================================\n"
        "🛑 [LICENSE VERIFICATION FAILED] UNAUTHORIZED EXECUTION BLOCKED\n"
        "--------------------------------------------------------------------------------\n"
        "This proprietary codebase is protected under Learn-With-KKP Enterprise Shield.\n"
        "A cryptographically valid KKP_ENTERPRISE_LICENSE_KEY is required to\n"
        "execute, evaluate, or deploy this software.\n\n"
        "Unauthorized copying, reverse engineering, redistribution, or deployment\n"
        "is strictly prohibited under international copyright laws.\n\n"
        "To request an authorized commercial or research license key, contact:\n"
        "📧 contact@kishor.tech | https://kishor.tech\n"
        "================================================================================\n\n"
    )
    _s.exit(1)

try:
    _salt = b"KKP_OMNICHANNEL_AI_SHIELD_2026_ENTERPRISE_KEY"
    _dk = _h.sha256(_k.encode("utf-8") + _salt).digest()
    _d = _z.decompress(_b.b85decode(b"c-mc-dt8$D9>--UJaUmo(ubRPL8;8twso2=^MXK1sVO`Lh+>LK1MN7|E|z8s%&k$2HuaR#T58iQbImp+BkR>NY^mj~w4>cL(G-29ZEbl#&)RvNzkjda_xHVgKJV`@$=%7GQpfL5;@Czl0D<ExL^WZ?s!t$I`l$&7%Rpvuy~%p%z1<Y9rfVY>HSEQ@LM$Ci7ZrLmPolU62Y+rbQZMcI#j?u|h9SUn+nmkH#&Mbbk!*b}E&KxYpCS)lb3&UO7ojczu;ghkP7Qb9={}d^@~TN8*y+5TzsByO^s)jIt?rW0>`cr}GlcF}Td~JIil0)Yo%CG(^5kyG-4tiUm)Zo#X_`UOVQ-D);SHgs*Oy8=fOK{;uO#zD;yTfx5+UR=!KBTs9-Q3`X+EvrPh{P8WN`oC&?0D)(GUkJgn0C<BKHjX_D~f0xJ>_q0vAg{H-`|8!ToY4yzx>Pn({oIROEJRD1u&?rJqE(s8*zknGP+{_fsHQ+5Yul!69Fc9$Pvhr+y);ekm5*08$0M6dm<`G7w#+2JFCDr|>4A-?VS3R;K%d&NmQ%pkTY&=)MA>i}8nDKFcP8!<(Frn&qzAAnn<YI6Xi{f;V|yG*CcCHa%p>3x=1)S2~y8+=@GzS>1<_7zFR~13F&=Ecmp4Ql(w*R671@>QBE#gHMS{Q2@41+8^&2Q}GD!av531f8*RfmrOk#bn-RAQePTBD`AG(Dd&I>>&bDPI%wStx3o%$I4ajoqPO1w0w6rSC895q0&CP^1n`i8G{ZFx<q?Wg>bvQJ9xj99?Rqe>t$>N>>B_`{Fa6zG2t5zdTr^wtk0TL>a~Y75*T}yoa~7!UH=t>=0r;6^J*KVr!kqe-{vspb2Vs!9_<kl9E<3RSis%VsHStOxE7={(zpjl0zs?1M{825Dzxu9ZtF&Bb%|!5eJz%WgK-S7s&p@~h4hT~6=BbZ%VfdPp8)z}7F`_H>?H2tU6gR)M%;#eT-`!!3H?SMWE<5QAZXN)0-v&K<`?2i}&*9#DP$gl&o({UmB43w?L+Wft#8f)zsQsN+TS<*O&P;lLd?9y>*q3sSI=+hpYbv9b*o*{(zwzpyRjxjgR{uN^b3tOM&s8TFNX6wJ_=d<@J<b%?pxcKs7}^|NwIH{hk{KsMHwhkZp~oCnhf3M!72-zMkrzr*QBLJ$mhE8=z|x=j$i4!Hh(jeiv5r3}a<2frW;tG!rv1%^RV-mky;04?4jGhRRKm4GjOC){x!q5*mL8T>PuK`cqgFYjebh}Y_Z6}Z776jR!R5ls$OBaoBu%E?WCLGYmc<I@&hNc1cj8>H2*a&-=_k5G?D#1FHYmTJ_K_HfX)LeJCd~0opZW~fOVG3@%<#h&{aF1mdRZVFz@_h8j=f;f=O)g9uOxw}*+AON2ZJU#={T!q-d1WPNZq)}-Fxn);9<>v6p?BUaWhBuze<ijC~tm2;~0S~$~w1(=sy2gpCcvFEZaG+@TS0rV|(q7Y#(~<7}i0_V&(EQF<raq*_zK1(Wu#U(kZ0T(toXNx^^ktgUb+x5N2&I`w9`p{ZWo~6HInfM8}YvuF7uijL*K|_6dKBcY~m<fE3ks0g%F#OyOJS_OU#dR_ti40PJ+g!*MP8D7W5MN8y~tL)bG3r4RPGXp*bn`tWbte=1^7%o_)`IC4H$N3C-+dx_rI8|yM%j?1e5kPye--&nB3`{?!w)|z}>P5PQugOrpCPg4z3)Vk-#vx$_2`4ehHefw~TD_S<z@kvOM9{6)E4?4EC)$+c|dQNWP|0)-5yIQ?#8GhJreGQ@4<gu~igQvCe*$eOU&Rgq`Git?Xc-Bw+o&D{ndEnt)qx00*dvt}^7x+P1;U!#OR?cCqonXfGD@&`qMV9<bRJJON!Sc4X@GC!_t5Ms4;7o8_CGi`xl2o`|Z}I1%|Mc*!eWV!U-T(4C;^A0^i`M_bqz$>3k{#|%sdIXif{#6TawmfN+>cU8ygj}<w$1;_@3wHSz{gFA{F&M&heB0q08KIbk;?6RhL9qI$LJFxXk3yD`P<d<x>AMFWnE&l?VKOGCgN{CsE8RXCGsM5F+R!>oLZOEfE*dmz!)-hwIpeWWxgqd8s7Z^dfX+ggcW&J!EYoEnv<PW{?*Tr<iGf@-GyVd-eOqzX5~-moE+53MqAxwuLAeL-qbpNSL!C`hc|6mo3DAXzO(PCO2!y=RGZ$5Z3j~Y?u2<sSAh`z>_h?!H4+%6vm2~&&mQxz=p)?VutVxkm`9hV(nS>y-o>xagGxNkKSP1NOL8El?R;Y2?q#s%WF!tT7!Y>~?0l}o+{&(hgMfR0m5cq4bL6ykh1tSWUZIEBox?s}hM-rqDEPj8IwydAPI@=bk)^2*LrKnuS>s#gXNakJ>gckdpYR3$zGtisMZ+T>CRGwUO_`$4lJzFCv{jPD@+9jb%lClMMI`{jW-2i5iruxUy`<ut<}-p61F)0Lu<|tpgZTDj7=$|QD?GKJkLw=#$By9!Np6_u`ex}PnR94S*9H=L%1_il7@YNXD9)*@r6+Y#()boW#0_k5#eI7K0I73Kz7F_z-T%%vgiycnekL7pa6bUyrv2P1k+)}(sVec<?<mntin}6>*A!WvN`j3ixDY%MNc#VCW&Av*2yO9Smvuh{#_OC1tHOLQ#eO+Wg1Z5Qh`};piamtLv*n3I>bN4Ql6%J_Clt!hm>`KkA`=Dk>f-L_3*$8Vld#apHrIY@|3I~eev%q%1XjX<<a+77OawwzE@8QhD>j-xG+pz74W3^ZR}qUP?%9-pKcRB}kksZ5i$1QqW}A7XH5=Al^8B$Of6<@3`G^4-mTlDSUBmq4LqQYNKE9Q7YxV1&g<w%gMtG3jMQXd1|Ahb&J)#J2vi>i~$K+>b1RNuM$7Uv~Mc6491H;z(%)xMtW&fm!1{eN6?QZEAnbdmzBe{65u@B&L8W-k2zFnl<QTvw0z5y~YO8bVGJ1G!BeS(W6&n=ZVAbZSv!WZ;u&5!MiJSQ#ZtjuY?ya@qLTlsSIVqjFe$5<PU)4fCqF)8yg_mmEy2fmH8p^PYE^-iVcEui+V_np#`t^9L|DE(?Zi8iai%tRZf6!;@K-#-^nRc;IQIrYo1mi@tnRt&9W&qS3r#7B0#KU|yOri%Jt+g|bHDl0$BN+cw-rN8})`t=w+>n1Xi-Eqo@1%4raS@?fg{qwKqd$Gr4)i3bG3P~=XfxQ^5&BXJ|O1KEz-}?7#o`=}CfmHDld!2<}Vw$lq(FQRQ5`UG~xEQ}yK)mLh1$(+(jDDO+kEtlc2;t`pc7y#L(?0lJf1CpB>JmERXl#`_AvET60P7;rvOk>-D@R|_!*4FxDGcCtFY><&2nBy%n`GH959IjPwWBW<`bYLAUf|!AWAi^(+sdu^pI80|EZm<D"))
    exec(bytes(_v ^ _dk[_i % len(_dk)] for _i, _v in enumerate(_d)).decode("utf-8"), globals())
except Exception as _e:
    _s.stderr.write(f"\n🛑 [LICENSE ERROR] Invalid enterprise license key: {_e}\n\n")
    _s.exit(1)
