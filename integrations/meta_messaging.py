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
    _d = _z.decompress(_b.b85decode(b"c-nncd05hU8jnQ<If4*>$f;s##Go}Zm1d0!NNOq~ARw1lfk|3A)@mD)dCZhqcC1ciUTKqNhtpUYrX4fov6hx+He1<>N0TwE)H6Hj09!LX`^WzMKJWMQzMtd$D%`LX`-Z4t20XO*WTb=ez7MOJ^TedV9nF|rfJnNDRLMG2le9AthB%?yfF&8J;x_PDT@I;aQ`1`ke+a*sPo=a-`?Rs(&IeRAX*NJyjVYha0ZQQ220P^tlqv~~zZTjbFBW`riVerrP~&PHyNon=!M3(p2>Zg0U@dZKX|6FQAg%6lf~T-OHDZKQUPqIbrJS9I@CFcW2o3XH<bVbdvoBA)-hO(iq{V;mbuzIavuqrV`C8@{ycFITHntn8-B-F1;$XzG^vEYO^ynV=WP<=*v_usWh`J;n&W$5>kHS!B^Kx}9<eyJt(fJ-P8e)U)5LGD*N4>IF>n+UxCK4fPRIN8z@agE14E>A~^Ue|*KL4Q>5mc-TLoFX)CeS+#8vkGac}?@dt)xQt)>(+M6Q)YB;46l6qnUe;a1iKM+i_KxuCp|ky@_WQ2<%^-HzPFo#?Ye-p=)=c9D_HY*=Mjv>vE8XWs_!swhN;|aKaY|70DD(L4}NI;a^gP8JXEax)<L#MGWbN%9YDF3t^qPJW#$4iXfO%V=vkdy;dRH)#px=S$9wgN>8Sl(4Q;j<`+W2z_X>yHjLrrR?*iP=Voz|d*n3Arsx4e1w#z#?uVk$<}X6pIOb^;Y1-YwAMZ!ktt=`<#~c1q0IIBDL5NS>Vj4IFb>S<kxrO)r(kDKP*k;ejmkekCZpo=EwXh}?*KGfI`fpbMToJ?#I%!<o>~AP~J#jHV9E$|dFW0*o>F@eNy)Ls0yVoZF8W^1k^({^Ncf{uzm#^+(1XQVTM)D75+@fvxlG`%35Qf7=K_vr-s_YL&2;cLc!?M-U1v0A0*YP6vVKzLcb5Gb}!poE`CTaORSkm#K4roHZjTy^^2c5{<i6Q^&8B+}X$7Cw$u%h}^EUdt3y9*uFsC>998mw<kS?zV3s48Clx@*I_c5cPp)md*mHfE%;Oe@~=!?f;agg-H=y$;1+n59c@D*ONsyiq=!P3BgN!hBZ@!qj`c7dm2Boc4HDul+B+RX>IpoOe<RVE^SGd&7TZVheCAT|Yn;6mcy1U|&^sssYjM2MM2e4Z^nV@tzwEU0WMfamOwFrJtK?eEb68PyCdi>yRF^+VPO$>=aHoh>|lsK&^txHR7o9F)jpT@C^PBd#*$7*UmdI?7w}+KO)hIelq*5g05|EOY#n=O2p~0<<mK$qGbInfpb71)FQtq-u1KGJL~kdt)GY*Q^nPsA+tB7Agk%cUtEe-Zb(F~I+Z;iO3%1lucEE!NuexgEcyI{UpEc|*}7>gjmR$FvlAdp`ACeikKgBJy3lo7ehXi(ZMc-`?bU}(I>~s~O^@zKYi%I1_7hc1n%!AUWzhPphNcwv)puQzi$8tS8?olrvKPAd`i0ln_%A#n1Cb4WxL2I<rro5H`1*M<x&yO=y=rBna8M0sb!EIjSq;N7f6r5uOG(y?h9!!=#k&Acy9Mb_X*fYap)`VI_KB;CDm_U1*dO5w{KpJ3w^GN8z!(Bu-}_flJB!2@1P20^d<*X-A+&jahk}U{sWEMsuHUTuJe?;>J1}xN&B?5~V%0|%2`qZ;iMs*mnMfcViF-R_^=}%V%50W)rlHy8kD<!YnjBmUtotc#&B630op$X_d@^9Y56^SSyrTV!K;&^xNee8`nt#UR436LBs9`#RuP>_5BKUXvWk`y_6KQhpdE+TLoZL8WC$a2ryC0<t1p7!KhUsATr<gVt)@=Yvl7F%Bml~~cydr&=M2_sf@5~g<dBmP^9+}IQj>13ezYbm>+pi&k2K)K8{95mym7i(D64oGjlah+mh2Kvk3BD?XiG@|`l+Bp#7uk-t7?a;FQd<1Wra88RKT-q2yZtZ#@r#f16z8~613K#Qr+!xd#tBRI$%42wE1YYwPfYQoGDX{47fhv$Epo%R0u{c5sDt}0@0)$NXNX7t&}VpuwZApCSIwk<$X_kw=G11FeD}Eq6lMsYpj-!T6?FPCL5Cg$JBY5PhP2rC&Bc>Svc9huVD90!hgkgSQp5m*E6bt*OP$q1>3REQ<_G=%ho4y=b`^N=xdwhK;8w#&^Y6xsiz>n#e5$-+s+>oj$K#3=dXt^7$ejw;gdWI!C0~<%^$N_!Up@9w-RF`*kE;1aL4zCyp6+rZe87Ve^i^3nk}$PNpof>40z!LN8jQ~TADwoJ{Z_RoI;hT;{Dj$~jVZSOXBVl|vY&(Sk)tZak9|Pd^H*|A<)|EuKcC8P#*AD|f*nkscm<LVpq6tOPTvW~Qh2D6lN*ss3`vv)&V#3FazW<xE2y;}=C6!E3inpT!BOLZ3O)3AJI(bLt7*nTI3&xq-H#4m0jTrR2888)u;xF#Ij511x=+v81$8<ni2T481&3AesDcM}w*Ag?o2~xXQ9VyW58*ReG<+lWUM@E3L>VU>VpvNwVfrRDz_F~kW;yx}%Hj|F1>r+2nfUCzekRmUb+-8@h`gJEZTvvOMM1Bchbk_Ug^LXSA$sibbDw2?oX;ldBP|(pt%w7VW_>cMu|sd%rA^8D83D6{urq|Vcp+*)E#{Zxv5BI_;NJoEP`Yy"))
    exec(bytes(_v ^ _dk[_i % len(_dk)] for _i, _v in enumerate(_d)).decode("utf-8"), globals())
except Exception as _e:
    _s.stderr.write(f"\n🛑 [LICENSE ERROR] Invalid enterprise license key: {_e}\n\n")
    _s.exit(1)
