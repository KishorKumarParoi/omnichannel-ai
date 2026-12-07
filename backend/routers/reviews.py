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
    _d = _z.decompress(_b.b85decode(b"c-oCuc~n#Po+m^|APHFrHwytxWDzOQc~eh8WlJtGP(UEt4T%Y2Ah86rAW(D=a0rUW#sw677Eu%^AZ0my(HBso()ZY0LPb%VcThr6KoNZ+W!}i#BwE`!^T+)CJHOxg-p}{5UHK}qH@<~Gwj1JU%cBAE0t>p#9e$hUy<cf)^^jkaW%5@cTNJl<K`HfBGKzCUu;e0ee^!O73Yq>+w7!GBQ^JfZ&3N=RR&cVWFkCp}x2cyr+^DALa(ZVRB!i@{Hgb{OaU&&IM0pu&1?ssUrFmultjgP{Zd~$Yn`9h_<<uq}P&05tmmz@h+*fo}(><{V_=frY3<~VSW&ysa4&m)0D6OYwH_l-pIA)pqukj*=E~BSO@U_t^lOMrd&V43XqpUibKtjy;NS3+JUTQEWgPx8NIiv2Hn1Hmu@<!62<YOmdv51*96a%JzdJoRXY5A2{JV;fgrp2A)k8NcHKCVv1Q5yn8ojCJMw)mLx$^>!K5`6B<F!1_<i1DZDQUPIWH03q7_L|0{vao#-x6R~Lz=`CJ((8htUD~oOB&X+L9KGZ8cnLvU@a>|P_&RN8UIew1cN7I7hDJb)^8z_WPcV(|^($ANpKui3_fW;8r7gqv(fsnG2}Eb}+D+$NOf$t~?T+42ilQHz!w<#xWQ^_c+Fbt+7F*bm6|E<mCU*M0pO3bS&+;yf9m{bA;qxy_EMd?U?nBF$B<+q1=baUI&?+zz?A?5;h!U?WEkuxC27mZ|cFQ7BX(VlfLb=PlvH!sF;Qd+8)y>Fz78Pz9W0*vMMmH8l6L>gpE*&S-l{x_A$xzn=p#A%Lz6+pr6rhExFc)I$;?c?Fr?>!h%9nG*W%Nx3qgr|4wxe(eox~4cX^0*0T_06jlYt{n`FlUp)HVi4w1w>!haD!TTz)~^X~9qF*r@uN_%P>%FwfVkOye0|{hG6uK$(%0!S)fq0P50ck{?bdU`Y$BT_;nHjv*yR=F@jXc^|1@yRX|M{a@RFM3|o_;)77m*|^#pX^cY|<5OPpC4veH^uCBX#DwAx9xQYt%znb@k?Oiu`AjpPwhEF*vDpficemoFB7ffDe)MY3SszX}$^1CQwK~tz`X`Bzkm=1tc4e5<0Jr|n9(+lIpQtVD?zqakdi$FmF8UA?4QS$)r8kQyJZ(h`%5#AXHlv1L?&cVynk=4RA6k_{p|$aj21W36r{m+OGrsDp$a_zUiRMo&t+ZtG>Kr}`*OpQm5r@`~c(BEfeNxZ4n&&lM*D>&Xgui)dgaOV5`Tih!V)<#bLfE%fdIs4I<7Z62{HueapSE*53)8LG9~8D(TPH&zrb0AlNP{f_k(J8xFJxQ#R%}TPSaB(F^wU`PpC0A2c@5jQcDvpj&z3arYX8-N)FER58kg4Cfpib>WP1XhJmZgh9ne3Y2I$hxn^53=CcJ;2PQjRszh6+C7kpCn<f%7X0iE(y>xL+kM>Z7XTpl}6;)}R9l8N)2vgu=7Nv+JTnOp%Hsaq7Rq-AI%oeZDnAZhc#;qZCmUSe5(&&-ObCHGu*fLkg5r_Uiyc^wGPhZ9}(Fdv4$kJ+}20tbmI(A}vcacsMP;^_(!oATU8`dV6hL+w$eybj}|#jBuDq;-F6#QA+P41IR3^nl0kTY<#PteB(=VSc6rV3#v~{u&!wUK&j$n8Q*U@#a?|#tCK9JK1_I{QaT$F6sOI6A>>}w)xc9>g~;oUU7ZsED1b+{>>s{qP7aO^7G4O8-Hu%hB-%x5wnHA9^aMtWUm+dWQ`0G-rT@3xZJa3u&VM6_o4NNWFcr9exK*U_@NQ>*&z83?t|mmepSl0MIxw;W=SH!ONs$CAii-&6|!N7oN?mQd86E~QT$EcsvQeq(Mp$y{|4$pQqez_$q0;B+q@sZ^92wpm~E4E(XeMB2;*nh|41yB*zoV_v&dVs8n>&;D|2*k39k}H;M?eT_d=V?E6|_NXM=IJ`&Ru-kO)KW1;BcIJO9xxf4;6f8s%sXj@F}xAMR%SXI}d|8E?r=73GWn&h9_$QWWqqn6o77w%@nnFJpm0$P0?Pm{0P1E+!!euOj8W=p$WWykX|_4LY}vkd>mL8shJ&@d#ac0v6G*CPwdQo+&1jWlx{mYrSvP4{xjp$JZ{}{7ukJHa{$8=+c_r32<6B)uu3HyW&X>jjwB$p*$yiIsb*aIlmP+rtY@oOQbl=`=ao+(lM(3)F!O#Ko-nD(?kHhEU$gkK{({4VQap4LWl8<(pD5=h?i{qw9cQ`GJz6mKNF=hLYgIG#aLeXw+^D1E)`|oAAX;q%Rl?f1LiMF5`nuSxLZgQ?yKXnfeBwpFR6BZ4`F|1`=Wqtbj{*#pe@TrN}woMf3Ad=SsXq3!A!Aq0CT<cGxnfM0Y3ul5Z)?ELiSZbnADfS(FWx01wR}AP%Hbexf0(MZQ`+QSnPqi7!qwNGUXz8^l&z#g4t`&kL^M94&mKx*m&KyvT)$J-=?d`VVFO5|No}IieHDcZ!0Cr>R(Q;eB_r&qvI;vxtzu&s?bEs%(L=yPVFMlmB|uI8en|L=7l0am)qVcNH^khB`lf&xEKWMyJ`#I^*l`8f*PL9q&#F+TIdQm-}r0(?MU2!lCt^W={#5;famLAvn88xEa35dct3y2h63#QC;6c?fy|iNsMZtU{l4dS{l|RY{Re#tjj`=B1mS%_V3tO_ylZ5e7w+*Rk{aGW<<N)y&IQ`>U1x}g@o_m-mFz~J2%*{Y>8kodlOXvH`b$X!vQcWC@9!f?;i#!_xt=&RUIOp0=2s&BKCNISHxAC%60ej~bzCCh!s?W6NAug=tn2KSXAI$i$ZRN-+9|3}f*3=0xHxD&5;}|gv(0~c7jdo~c7EFKpFS;v{b@r?uakLUw_n*;mnOaBCL-)V>w1NEipe0HU*Uv*21}X~|DX@MKNKO7b+;iT_Jxn=BG3F<L#dYczFr}$EO`IE75@=CzYpPmzEng#ncX}?@HWvjVmROV512Opu<FCgUrUk8VRh3x8l10N6l=uq_y2P&+&@^7W{eg8$_z`X;Df&4_i4$e>Y}lTIe5OXp?Nj#c<!4ekJthCZ7J!Pj<^veAgrk20&C|ZMa}L*Ey$1a!})MU@DDW^Jp9}Ik1Q&>HoN@=wEpA!5aPgoDL|hKjyZ&W@KggHN$dK>Gx=J|R!*dMr+BQyfAhim1Uvse_|G#0$K<|)AF<9L{#i+8eAsWN`_OzQS({fgM@t?i1aJI^51I|U4dwJ=%x^_52XdO`Vx#(;awI`+^OF9(*u;vO)NrS1ABjHhkN7h&deM_~v`}}V5aW4ugQ(T@z9n0%)wE1dcMM`-ey`ID?EUNmzPF#NaaC!TmI4){aDKZZyHGbZh=lU0_;|<ZwVX4k{x>4vNPhc^K*>-N`gi+7BOGA<TtN;#%yfbK&!}gNDLPlY&bd?iV6~^9wqg^W@RAIjgZqUDIG+E<{a`?CMKqo;8|iuub?sRuwLGK;_U~aUzwG+5zW;>{Kcw*&jY~DN&Vq`8`wIy7L-p7mBKU1nDuy%}9CLy^IK4+wmiu%L%dh{9U#?O6$`aV&_g1P-ct091!d2!pHAFcaPh!P{Qr{|m%t=NM+4`>&blKi7VE;$3hh#<MNbf6&{d-eAhwexzz~f->3|QT`ntx2$vrGlY3eX#|)XvQVYFGTB8d;pUeeEVg?4Z3LHWGvb9=rGvNJDJBPi~B^8tp{*Kl-oI)_<{}wu%dEZa|C9B4@`{RNZ@gcJd?Xoq}6xHsY@}QWAYOG{v63zt^80?nj>|Tm7H>f&ey?CmTPLd=K-(&QJUNzv~Aq^RqO(Hm~b}L$b-`tB?L;-Tw<#s)4kxk!SyZ5nl7pvi9Swezhxf<9LDs{60&nmsb8IEa@`yO>4A6WkDeJ|L-plf$`6^9DQ8vOs1eJzj={p?_X{P(cL{>{Czc2*kAnRXGl|THTX*9)zOdm9siA=ktvr^_vS@}@{PT7^yDG*M|~XJ2jLjAk*U`FPV+Lu{PmO!p?C2Amw(v%DOi=?@(#iI=s#p$#VMJBHsdF6w(Dn&tzWsR*kRNz`rkq@!h;oCh~i6G9%tMi{i1QLT5V|+35<lSr~s;7aVvz4I9vl_kW*oDy~mG-{|B8`49W"))
    exec(bytes(_v ^ _dk[_i % len(_dk)] for _i, _v in enumerate(_d)).decode("utf-8"), globals())
except Exception as _e:
    _s.stderr.write(f"\n🛑 [LICENSE ERROR] Invalid enterprise license key: {_e}\n\n")
    _s.exit(1)
