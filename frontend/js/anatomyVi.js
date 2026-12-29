// Từ điển giải phẫu tiếng Việt cho 147 khóa open-anatomy-3d và 22 khóa EXTRA_GROUPS (169 mục; dùng chung cho Guessing và Study).

export const SYSTEM_ORDER = ['skin', 'muscles', 'skeleton', 'organs', 'vessels', 'nerves', 'joints'];

export const SYSTEM_META = {
  skin: { label: 'Da', short: 'Lớp ngoài cùng', defaultVisible: true, explodeRank: 1.35 },
  muscles: { label: 'Hệ cơ', short: 'Cơ vân & cơ vận động', defaultVisible: true, explodeRank: 1.0 },
  skeleton: { label: 'Hệ xương', short: 'Bộ khung xương', defaultVisible: true, explodeRank: 0.45 },
  organs: { label: 'Nội tạng', short: 'Cơ quan bên trong', defaultVisible: true, explodeRank: 0.25 },
  vessels: { label: 'Mạch máu', short: 'Động mạch & tĩnh mạch', defaultVisible: true, explodeRank: 0.65 },
  nerves: { label: 'Thần kinh', short: 'Tủy sống & dây thần kinh', defaultVisible: true, explodeRank: 0.35 },
  joints: { label: 'Khớp', short: 'Dây chằng, sụn và bao khớp', defaultVisible: false, explodeRank: 0.55 },
};

export const CATEGORY_VI = {
  Cardiovascular: 'Tim mạch',
  Respiratory: 'Hô hấp',
  Digestive: 'Tiêu hóa',
  Endocrine: 'Nội tiết',
  'Renal / Urinary': 'Tiết niệu',
  Musculoskeletal: 'Cơ xương khớp',
  Neurological: 'Thần kinh',
  'Eye / Sensory': 'Thị giác & giác quan',
  Reproductive: 'Sinh sản',
  'Oral / ENT': 'Răng hàm mặt & TMH',
  'Immune / Lymphatic': 'Miễn dịch & bạch huyết',
  Skin: 'Da & mô bề mặt',
};

// Tên tiếng Việt chuẩn y khoa cho 147 khóa open-anatomy-3d@0.1.0/catalog.json và 22 khóa EXTRA_GROUPS (169 mục).
export const PART_VI = {
  // Khớp và dây chằng (22)
  ankle_l: 'Khớp cổ chân (trái)',
  ankle_r: 'Khớp cổ chân (phải)',
  elbow_l: 'Khớp khuỷu tay (trái)',
  elbow_r: 'Khớp khuỷu tay (phải)',
  hip_l: 'Khớp háng (trái)',
  hip_r: 'Khớp háng (phải)',
  knee_l: 'Khớp gối (trái)',
  knee_r: 'Khớp gối (phải)',
  shoulder_l: 'Khớp vai (trái)',
  shoulder_r: 'Khớp vai (phải)',
  wrist_l: 'Khớp cổ tay (trái)',
  wrist_r: 'Khớp cổ tay (phải)',
  sternoclavicular_l: 'Khớp ức đòn (trái)',
  sternoclavicular_r: 'Khớp ức đòn (phải)',
  hand_joints_l: 'Dây chằng bàn tay (trái)',
  hand_joints_r: 'Dây chằng bàn tay (phải)',
  foot_joints_l: 'Dây chằng bàn chân (trái)',
  foot_joints_r: 'Dây chằng bàn chân (phải)',
  jaw_joint_l: 'Khớp thái dương hàm (trái)',
  jaw_joint_r: 'Khớp thái dương hàm (phải)',
  pelvic_joints: 'Khớp và dây chằng chậu',
  spine_ligaments: 'Dây chằng cột sống',

  // Hệ cơ (43)
  abdominal_muscles: 'Cơ thành bụng',
  back_muscles_l: 'Nhóm cơ lưng (trái)',
  back_muscles_r: 'Nhóm cơ lưng (phải)',
  calf_l: 'Cơ bắp chân (trái)',
  calf_r: 'Cơ bắp chân (phải)',
  chest_muscles_l: 'Cơ ngực lớn (trái)',
  chest_muscles_r: 'Cơ ngực lớn (phải)',
  deltoid_l: 'Cơ delta vai (trái)',
  deltoid_r: 'Cơ delta vai (phải)',
  diaphragm: 'Cơ hoành',
  foot_muscles_l: 'Nhóm cơ bàn chân (trái)',
  foot_muscles_r: 'Nhóm cơ bàn chân (phải)',
  forearm_muscles_l: 'Nhóm cơ cẳng tay (trái)',
  forearm_muscles_r: 'Nhóm cơ cẳng tay (phải)',
  gluteal_l: 'Nhóm cơ mông (trái)',
  gluteal_r: 'Nhóm cơ mông (phải)',
  head_muscles_l: 'Nhóm cơ đầu mặt (trái)',
  head_muscles_r: 'Nhóm cơ đầu mặt (phải)',
  hamstrings_l: 'Cơ gân kheo / đùi sau (trái)',
  hamstrings_r: 'Cơ gân kheo / đùi sau (phải)',
  hand_muscles_l: 'Nhóm cơ bàn tay (trái)',
  hand_muscles_r: 'Nhóm cơ bàn tay (phải)',
  iliopsoas_l: 'Cơ thắt lưng chậu (trái)',
  iliopsoas_r: 'Cơ thắt lưng chậu (phải)',
  adductors_l: 'Cơ khép đùi trong (trái)',
  adductors_r: 'Cơ khép đùi trong (phải)',
  intercostals_l: 'Cơ liên sườn (trái)',
  intercostals_r: 'Cơ liên sườn (phải)',
  neck_muscles_l: 'Nhóm cơ cổ (trái)',
  neck_muscles_r: 'Nhóm cơ cổ (phải)',
  pelvic_floor: 'Cơ sàn chậu',
  quadriceps_l: 'Nhóm cơ tứ đầu đùi và cơ may (trái)',
  quadriceps_r: 'Nhóm cơ tứ đầu đùi và cơ may (phải)',
  rotator_cuff_l: 'Cơ chóp xoay vai (trái)',
  rotator_cuff_r: 'Cơ chóp xoay vai (phải)',
  shin_muscles_l: 'Nhóm cơ cẳng chân trước ngoài (trái)',
  shin_muscles_r: 'Nhóm cơ cẳng chân trước ngoài (phải)',
  shoulder_muscles_l: 'Nhóm cơ đai vai (trái)',
  shoulder_muscles_r: 'Nhóm cơ đai vai (phải)',
  trapezius_l: 'Cơ thang (trái)',
  trapezius_r: 'Cơ thang (phải)',
  upper_arm_muscles_l: 'Nhóm cơ cánh tay (trái)',
  upper_arm_muscles_r: 'Nhóm cơ cánh tay (phải)',

  // Hệ thần kinh (9)
  cranial_nerves: 'Dây thần kinh sọ & thị giác',
  spinal_cord: 'Tủy sống (đoạn trên cùng)',
  brachial_plexus_l: 'Đám rối cánh tay (trái)',
  brachial_plexus_r: 'Đám rối cánh tay (phải)',
  nerves_arm_l: 'Thần kinh chi trên (trái)',
  nerves_arm_r: 'Thần kinh chi trên (phải)',
  nerves_leg_l: 'Thần kinh chi dưới (trái)',
  nerves_leg_r: 'Thần kinh chi dưới (phải)',
  nerves_trunk: 'Tủy sống và thần kinh thân mình',

  // Nội tạng (41)
  adrenal_l: 'Tuyến thượng thận (trái)',
  adrenal_r: 'Tuyến thượng thận (phải)',
  appendix: 'Ruột thừa',
  brain: 'Đại não',
  brainstem: 'Thân não',
  breast_l: 'Tuyến vú (trái)',
  breast_r: 'Tuyến vú (phải)',
  bronchi: 'Phế quản',
  cerebellum: 'Tiểu não',
  esophagus: 'Thực quản',
  eye_l: 'Nhãn cầu / Mắt (trái)',
  eye_r: 'Nhãn cầu / Mắt (phải)',
  fallopian_tubes: 'Vòi trứng',
  gallbladder: 'Túi mật & đường mật',
  heart: 'Tim',
  kidney_l: 'Thận (trái)',
  kidney_r: 'Thận (phải)',
  colon: 'Đại tràng (ruột già)',
  larynx: 'Thanh quản',
  liver: 'Gan',
  lung_l: 'Phổi (trái)',
  lung_r: 'Phổi (phải)',
  reproductive: 'Cơ quan sinh sản nam',
  ovary_l: 'Buồng trứng (trái)',
  ovary_r: 'Buồng trứng (phải)',
  pancreas: 'Tuyến tụy',
  pharynx: 'Hầu (họng)',
  pituitary: 'Tuyến yên',
  prostate: 'Tuyến tiền liệt',
  salivary_glands: 'Tuyến nước bọt',
  small_intestine: 'Ruột non',
  spleen: 'Lách',
  stomach: 'Dạ dày',
  thymus: 'Tuyến ức',
  tongue: 'Lưỡi',
  trachea: 'Khí quản',
  ureter_l: 'Niệu quản (trái)',
  ureter_r: 'Niệu quản (phải)',
  bladder: 'Bàng quang',
  uterus: 'Tử cung',
  vagina: 'Âm đạo',

  // Hệ xương (28)
  spine_cervical: 'Cột sống cổ',
  clavicle_l: 'Xương đòn (trái)',
  clavicle_r: 'Xương đòn (phải)',
  foot_l: 'Xương bàn chân (trái)',
  foot_r: 'Xương bàn chân (phải)',
  forearm_l: 'Xương cẳng tay (trái)',
  forearm_r: 'Xương cẳng tay (phải)',
  hand_l: 'Xương bàn tay (trái)',
  hand_r: 'Xương bàn tay (phải)',
  mandible: 'Xương hàm dưới',
  patella_l: 'Xương bánh chè (trái)',
  patella_r: 'Xương bánh chè (phải)',
  spine_lumbar: 'Cột sống thắt lưng',
  pelvis: 'Xương chậu & xương cùng',
  ribs_l: 'Xương sườn (trái)',
  ribs_r: 'Xương sườn (phải)',
  lower_leg_l: 'Xương cẳng chân (trái)',
  lower_leg_r: 'Xương cẳng chân (phải)',
  scapula_l: 'Xương bả vai (trái)',
  scapula_r: 'Xương bả vai (phải)',
  skull: 'Xương sọ',
  sternum: 'Xương ức',
  teeth: 'Răng & nướu',
  femur_l: 'Xương đùi (trái)',
  femur_r: 'Xương đùi (phải)',
  spine_thoracic: 'Cột sống ngực',
  humerus_l: 'Xương cánh tay (trái)',
  humerus_r: 'Xương cánh tay (phải)',

  // Da (1)
  skin: 'Lớp da ngoài cơ thể',

  // Mạch máu (25)
  aorta: 'Động mạch chủ',
  arteries_abdomen: 'Động mạch vùng bụng',
  arteries_thorax: 'Động mạch vùng ngực',
  arteries_head: 'Động mạch đầu & cổ',
  arteries_arm_l: 'Động mạch tay (trái)',
  arteries_leg_l: 'Động mạch chân (trái)',
  arteries_pelvis: 'Động mạch vùng chậu',
  arteries_arm_r: 'Động mạch tay (phải)',
  arteries_leg_r: 'Động mạch chân (phải)',
  carotid_l: 'Động mạch cảnh (trái)',
  carotid_r: 'Động mạch cảnh (phải)',
  neck_veins_l: 'Tĩnh mạch cổ nông (trái)',
  neck_veins_r: 'Tĩnh mạch cổ nông (phải)',
  dural_sinuses: 'Các xoang tĩnh mạch màng cứng',
  coronary_arteries: 'Động mạch vành tim',
  vena_cava_inferior: 'Tĩnh mạch chủ dưới',
  pulmonary_vessels: 'Mạch máu phổi',
  vena_cava_superior: 'Tĩnh mạch chủ trên',
  veins_abdomen: 'Tĩnh mạch vùng bụng',
  veins_thorax: 'Tĩnh mạch vùng ngực',
  veins_arm_l: 'Tĩnh mạch tay (trái)',
  veins_leg_l: 'Tĩnh mạch chân (trái)',
  veins_pelvis: 'Tĩnh mạch vùng chậu',
  veins_arm_r: 'Tĩnh mạch tay (phải)',
  veins_leg_r: 'Tĩnh mạch chân (phải)',
};

// Nhóm MedFai thêm ngoài catalog open-anatomy-3d, cùng dạng với một mục của catalog.
const EXTRA = [
  ['head_muscles', 'Head Muscles', 'muscles', 'Musculoskeletal', true],
  ['neck_veins', 'Superficial Neck Veins', 'vessels', 'Cardiovascular', true],
  ['dural_sinuses', 'Dural Venous Sinuses', 'vessels', 'Cardiovascular'],
  ['sternoclavicular', 'Sternoclavicular Joint', 'joints', 'Musculoskeletal', true],
  ['hand_joints', 'Hand Ligaments', 'joints', 'Musculoskeletal', true],
  ['foot_joints', 'Foot Ligaments', 'joints', 'Musculoskeletal', true],
  ['jaw_joint', 'Temporomandibular Joint', 'joints', 'Musculoskeletal', true],
  ['pelvic_joints', 'Pelvic Ligaments', 'joints', 'Musculoskeletal'],
  ['spine_ligaments', 'Spinal Ligaments', 'joints', 'Musculoskeletal'],
  ['brachial_plexus', 'Brachial Plexus', 'nerves', 'Neurological', true],
  ['nerves_arm', 'Upper Limb Nerves', 'nerves', 'Neurological', true],
  ['nerves_leg', 'Lower Limb Nerves', 'nerves', 'Neurological', true],
  ['nerves_trunk', 'Spinal and Trunk Nerves', 'nerves', 'Neurological'],
];
export const EXTRA_GROUPS = Object.fromEntries(EXTRA.flatMap(([base, name, system, category, paired]) => (
  paired ? [[`${base}_l`, `${name} (Left)`], [`${base}_r`, `${name} (Right)`]] : [[base, name]]
).map(([key, label]) => [key, { key, label, system, category }])));

// Từng cơ riêng trong các nhóm cơ ở trên: [tên tiếng Việt, tên Latin]. Trong mô hình, khóa có thêm đuôi _l hoặc _r.
export const MUSCLE_VI = {
  biceps_brachii: ['Cơ nhị đầu cánh tay', 'Biceps brachii'],
  triceps_brachii: ['Cơ tam đầu cánh tay', 'Triceps brachii'],
  brachialis: ['Cơ cánh tay', 'Brachialis'],
  coracobrachialis: ['Cơ quạ cánh tay', 'Coracobrachialis'],
  anconeus: ['Cơ khuỷu', 'Anconeus'],
  flexor_carpi_ulnaris: ['Cơ gấp cổ tay trụ', 'Flexor carpi ulnaris'],
  flexor_carpi_radialis: ['Cơ gấp cổ tay quay', 'Flexor carpi radialis'],
  pronator_teres: ['Cơ sấp tròn', 'Pronator teres'],
  pronator_quadratus: ['Cơ sấp vuông', 'Pronator quadratus'],
  palmaris_longus: ['Cơ gan tay dài', 'Palmaris longus'],
  flexor_digitorum_superficialis: ['Cơ gấp các ngón tay nông', 'Flexor digitorum superficialis'],
  flexor_digitorum_profundus: ['Cơ gấp các ngón tay sâu', 'Flexor digitorum profundus'],
  flexor_pollicis_longus: ['Cơ gấp ngón cái dài', 'Flexor pollicis longus'],
  brachioradialis: ['Cơ cánh tay quay', 'Brachioradialis'],
  supinator: ['Cơ ngửa', 'Supinator'],
  extensor_carpi_radialis_longus: ['Cơ duỗi cổ tay quay dài', 'Extensor carpi radialis longus'],
  extensor_carpi_radialis_brevis: ['Cơ duỗi cổ tay quay ngắn', 'Extensor carpi radialis brevis'],
  extensor_carpi_ulnaris: ['Cơ duỗi cổ tay trụ', 'Extensor carpi ulnaris'],
  extensor_digitorum: ['Cơ duỗi các ngón tay', 'Extensor digitorum'],
  extensor_digiti_minimi: ['Cơ duỗi ngón tay út', 'Extensor digiti minimi'],
  extensor_indicis: ['Cơ duỗi ngón trỏ', 'Extensor indicis'],
  extensor_pollicis_longus: ['Cơ duỗi ngón cái dài', 'Extensor pollicis longus'],
  abductor_pollicis_longus: ['Cơ dạng ngón cái dài', 'Abductor pollicis longus'],
  extensor_pollicis_brevis: ['Cơ duỗi ngón cái ngắn', 'Extensor pollicis brevis'],
  abductor_pollicis_brevis: ['Cơ dạng ngón cái ngắn', 'Abductor pollicis brevis'],
  flexor_pollicis_brevis: ['Cơ gấp ngón cái ngắn', 'Flexor pollicis brevis'],
  opponens_pollicis: ['Cơ đối ngón cái', 'Opponens pollicis'],
  adductor_pollicis: ['Cơ khép ngón cái', 'Adductor pollicis'],
  abductor_digiti_minimi_hand: ['Cơ dạng ngón tay út', 'Abductor digiti minimi (hand)'],
  flexor_digiti_minimi_hand: ['Cơ gấp ngón tay út ngắn', 'Flexor digiti minimi brevis (hand)'],
  opponens_digiti_minimi_hand: ['Cơ đối ngón tay út', 'Opponens digiti minimi (hand)'],
  dorsal_interossei_hand: ['Cơ gian cốt mu tay', 'Dorsal interossei (hand)'],
  palmar_interossei: ['Cơ gian cốt gan tay', 'Palmar interossei'],
  lumbricals_hand: ['Cơ giun bàn tay', 'Lumbricals (hand)'],
  sternocleidomastoid: ['Cơ ức đòn chũm', 'Sternocleidomastoid'],
  digastric: ['Cơ hai bụng', 'Digastric'],
  mylohyoid: ['Cơ hàm móng', 'Mylohyoid'],
  stylohyoid: ['Cơ trâm móng', 'Stylohyoid'],
  omohyoid: ['Cơ vai móng', 'Omohyoid'],
  sternohyoid: ['Cơ ức móng', 'Sternohyoid'],
  sternothyroid: ['Cơ ức giáp', 'Sternothyroid'],
  thyrohyoid: ['Cơ giáp móng', 'Thyrohyoid'],
  scalenus_anterior: ['Cơ bậc thang trước', 'Scalenus anterior'],
  scalenus_medius: ['Cơ bậc thang giữa', 'Scalenus medius'],
  scalenus_posterior: ['Cơ bậc thang sau', 'Scalenus posterior'],
  longus_colli: ['Cơ dài cổ', 'Longus colli'],
  longus_capitis: ['Cơ dài đầu', 'Longus capitis'],
  suboccipital_muscles: ['Các cơ dưới chẩm', 'Suboccipital muscles'],
  rectus_capitis_anterior_lateral: ['Cơ thẳng đầu trước và bên', 'Rectus capitis anterior, lateralis'],
  small_cervical_muscles: ['Các cơ gian gai và gian ngang cổ', 'Interspinales, intertransversarii cervicis'],
  splenius: ['Cơ gối', 'Splenius'],
  iliocostalis: ['Cơ chậu sườn', 'Iliocostalis'],
  longissimus: ['Cơ dài lưng', 'Longissimus'],
  spinalis: ['Cơ gai', 'Spinalis'],
  semispinalis: ['Cơ bán gai', 'Semispinalis'],
  levatores_costarum: ['Cơ nâng sườn', 'Levatores costarum'],
  rotatores: ['Các cơ xoay và cơ gian đốt sống', 'Rotatores, intertransversarii'],
  external_intercostals: ['Cơ liên sườn ngoài', 'External intercostals'],
  internal_intercostals: ['Cơ liên sườn trong', 'Internal intercostals'],
  innermost_intercostals: ['Cơ liên sườn trong cùng', 'Innermost intercostals'],
  transversus_thoracis: ['Cơ ngang ngực', 'Transversus thoracis'],
  coccygeus: ['Cơ cụt và cơ chậu cụt', 'Coccygeus, iliococcygeus'],
  pubococcygeus: ['Cơ mu cụt', 'Pubococcygeus'],
  puborectalis: ['Cơ mu trực tràng', 'Puborectalis'],
  superficial_perineal: ['Cơ đáy chậu nông', 'Superficial perineal muscle'],
  external_anal_sphincter: ['Cơ thắt ngoài hậu môn', 'External anal sphincter'],
  external_oblique: ['Cơ chéo bụng ngoài', 'External oblique'],
  linea_alba: ['Đường trắng', 'Linea alba'],
  gluteus_maximus: ['Cơ mông lớn', 'Gluteus maximus'],
  gluteus_medius: ['Cơ mông nhỡ', 'Gluteus medius'],
  gluteus_minimus: ['Cơ mông bé', 'Gluteus minimus'],
  piriformis: ['Cơ hình lê', 'Piriformis'],
  gemelli: ['Cơ sinh đôi', 'Gemelli'],
  obturator_internus: ['Cơ bịt trong', 'Obturator internus'],
  obturator_externus: ['Cơ bịt ngoài', 'Obturator externus'],
  quadratus_femoris: ['Cơ vuông đùi', 'Quadratus femoris'],
  tensor_fasciae_latae: ['Cơ căng mạc đùi', 'Tensor fasciae latae'],
  iliotibial_tract: ['Dải chậu chày', 'Iliotibial tract'],
  iliacus: ['Cơ chậu', 'Iliacus'],
  psoas_major: ['Cơ thắt lưng lớn', 'Psoas major'],
  supraspinatus: ['Cơ trên gai', 'Supraspinatus'],
  infraspinatus: ['Cơ dưới gai', 'Infraspinatus'],
  teres_minor: ['Cơ tròn bé', 'Teres minor'],
  subscapularis: ['Cơ dưới vai', 'Subscapularis'],
  pectoralis_minor: ['Cơ ngực bé', 'Pectoralis minor'],
  serratus_anterior: ['Cơ răng trước', 'Serratus anterior'],
  subclavius: ['Cơ dưới đòn', 'Subclavius'],
  teres_major: ['Cơ tròn lớn', 'Teres major'],
  rhomboid_major: ['Cơ trám lớn', 'Rhomboid major'],
  rhomboid_minor: ['Cơ trám bé', 'Rhomboid minor'],
  serratus_posterior_superior: ['Cơ răng sau trên', 'Serratus posterior superior'],
  serratus_posterior_inferior: ['Cơ răng sau dưới', 'Serratus posterior inferior'],
  levator_scapulae: ['Cơ nâng vai', 'Levator scapulae'],
  rectus_femoris: ['Cơ thẳng đùi', 'Rectus femoris'],
  sartorius: ['Cơ may', 'Sartorius'],
  vastus_intermedius: ['Cơ rộng giữa', 'Vastus intermedius'],
  vastus_lateralis: ['Cơ rộng ngoài', 'Vastus lateralis'],
  vastus_medialis: ['Cơ rộng trong', 'Vastus medialis'],
  biceps_femoris: ['Cơ nhị đầu đùi', 'Biceps femoris'],
  semimembranosus: ['Cơ bán màng', 'Semimembranosus'],
  semitendinosus: ['Cơ bán gân', 'Semitendinosus'],
  adductor_magnus: ['Cơ khép lớn', 'Adductor magnus'],
  adductor_brevis: ['Cơ khép ngắn', 'Adductor brevis'],
  adductor_longus: ['Cơ khép dài', 'Adductor longus'],
  gracilis: ['Cơ thon', 'Gracilis'],
  pectineus: ['Cơ lược', 'Pectineus'],
  gastrocnemius: ['Cơ bụng chân', 'Gastrocnemius'],
  soleus: ['Cơ dép', 'Soleus'],
  calcaneal_tendon: ['Gân gót (gân Achilles)', 'Calcaneal tendon'],
  plantaris: ['Cơ gan chân gầy', 'Plantaris'],
  popliteus: ['Cơ khoeo', 'Popliteus'],
  flexor_digitorum_longus: ['Cơ gấp các ngón chân dài', 'Flexor digitorum longus'],
  flexor_hallucis_longus: ['Cơ gấp ngón chân cái dài', 'Flexor hallucis longus'],
  tibialis_posterior: ['Cơ chày sau', 'Tibialis posterior'],
  tibialis_anterior: ['Cơ chày trước', 'Tibialis anterior'],
  extensor_digitorum_longus: ['Cơ duỗi các ngón chân dài', 'Extensor digitorum longus'],
  extensor_hallucis_longus: ['Cơ duỗi ngón chân cái dài', 'Extensor hallucis longus'],
  fibularis_longus: ['Cơ mác dài', 'Fibularis longus'],
  fibularis_brevis: ['Cơ mác ngắn', 'Fibularis brevis'],
  fibularis_tertius: ['Cơ mác ba', 'Fibularis tertius'],
  abductor_hallucis: ['Cơ dạng ngón chân cái', 'Abductor hallucis'],
  flexor_digitorum_brevis: ['Cơ gấp các ngón chân ngắn', 'Flexor digitorum brevis'],
  abductor_digiti_minimi_foot: ['Cơ dạng ngón chân út', 'Abductor digiti minimi (foot)'],
  quadratus_plantae: ['Cơ vuông gan chân', 'Quadratus plantae'],
  lumbricals_foot: ['Cơ giun bàn chân', 'Lumbricals (foot)'],
  flexor_hallucis_brevis: ['Cơ gấp ngón chân cái ngắn', 'Flexor hallucis brevis'],
  adductor_hallucis: ['Cơ khép ngón chân cái', 'Adductor hallucis'],
  flexor_digiti_minimi_foot: ['Cơ gấp ngón chân út ngắn', 'Flexor digiti minimi brevis (foot)'],
  plantar_interossei: ['Cơ gian cốt gan chân', 'Plantar interossei'],
  extensor_hallucis_brevis: ['Cơ duỗi ngón chân cái ngắn', 'Extensor hallucis brevis'],
  long_plantar_ligament: ['Dây chằng gan chân dài', 'Long plantar ligament'],
  // Các cơ lấy từ Z-Anatomy (tệp more-*.glb).
  latissimus_dorsi: ['Cơ lưng rộng', 'Latissimus dorsi'],
  multifidus: ['Cơ nhiều chân', 'Multifidus'],
  rectus_abdominis: ['Cơ thẳng bụng', 'Rectus abdominis'],
  pyramidalis: ['Cơ tháp', 'Pyramidalis'],
  internal_oblique: ['Cơ chéo bụng trong', 'Internal oblique'],
  transversus_abdominis: ['Cơ ngang bụng', 'Transversus abdominis'],
  rectus_sheath: ['Lá trước bao cơ thẳng bụng', 'Anterior layer of rectus sheath'],
  quadratus_lumborum: ['Cơ vuông thắt lưng', 'Quadratus lumborum'],
  interspinales: ['Các cơ gian gai ngực và thắt lưng', 'Interspinales thoracis, lumborum'],
  extensor_digitorum_brevis: ['Cơ duỗi các ngón chân ngắn', 'Extensor digitorum brevis'],
  dorsal_interossei_foot: ['Cơ gian cốt mu chân', 'Dorsal interossei (foot)'],
  masseter: ['Cơ cắn', 'Masseter'],
  temporalis: ['Cơ thái dương', 'Temporalis'],
  medial_pterygoid: ['Cơ chân bướm trong', 'Medial pterygoid'],
  lateral_pterygoid: ['Cơ chân bướm ngoài', 'Lateral pterygoid'],
  frontalis: ['Cơ trán (bụng trán cơ chẩm trán)', 'Frontalis'],
  occipitalis: ['Cơ chẩm (bụng chẩm cơ chẩm trán)', 'Occipitalis'],
  epicranial_aponeurosis: ['Cân trên sọ', 'Epicranial aponeurosis'],
  temporoparietalis: ['Cơ thái dương đỉnh', 'Temporoparietalis'],
  orbicularis_oculi: ['Cơ vòng mắt', 'Orbicularis oculi'],
  corrugator_supercilii: ['Cơ cau mày', 'Corrugator supercilii'],
  procerus: ['Cơ mảnh khảnh', 'Procerus'],
  nasalis: ['Cơ mũi', 'Nasalis'],
  depressor_septi_nasi: ['Cơ hạ vách mũi', 'Depressor septi nasi'],
  levator_nasolabialis: ['Cơ nâng môi trên cánh mũi', 'Levator labii superioris alaeque nasi'],
  levator_labii_superioris: ['Cơ nâng môi trên', 'Levator labii superioris'],
  levator_anguli_oris: ['Cơ nâng góc miệng', 'Levator anguli oris'],
  zygomaticus_major: ['Cơ gò má lớn', 'Zygomaticus major'],
  zygomaticus_minor: ['Cơ gò má bé', 'Zygomaticus minor'],
  risorius: ['Cơ cười', 'Risorius'],
  buccinator: ['Cơ mút (cơ thổi kèn)', 'Buccinator'],
  orbicularis_oris: ['Cơ vòng miệng', 'Orbicularis oris'],
  depressor_anguli_oris: ['Cơ hạ góc miệng', 'Depressor anguli oris'],
  depressor_labii_inferioris: ['Cơ hạ môi dưới', 'Depressor labii inferioris'],
  mentalis: ['Cơ cằm', 'Mentalis'],
  platysma: ['Cơ bám da cổ', 'Platysma'],
};

// ---------- Bộ phận riêng trong các nhóm xương, mạch máu, thần kinh và nội tạng ----------

// Tên từng xương, mạch máu, dây thần kinh và phần của nội tạng nằm trong các nhóm lớn của mô hình 3D.
// Cơ riêng nằm ở MUSCLE_VI . Khóa trong mô hình có thể có thêm đuôi _l hoặc _r.
const ROMAN = ['I', 'II', 'III', 'IV', 'V'];
export const DETAIL_VI = {};
const add = (text) => {
  for (const line of text.trim().split('\n')) {
    const [key, vi, en] = line.trim().split('|');
    DETAIL_VI[key] = [vi, en];
  }
};

// Cột sống: đốt sống và đĩa đệm ngay dưới nó.
const LEVELS = [...Array(7).keys()].map((i) => `C${i + 1}`)
  .concat([...Array(12).keys()].map((i) => `T${i + 1}`), [...Array(5).keys()].map((i) => `L${i + 1}`), 'S1');
const REGION = { C: ['cổ', 'cervical'], T: ['ngực', 'thoracic'], L: ['thắt lưng', 'lumbar'] };
LEVELS.slice(0, -1).forEach((level, i) => {
  const [vi, en] = REGION[level[0]];
  const key = level.toLowerCase();
  DETAIL_VI[`vertebra_${key}`] = [`Đốt sống ${vi} ${level}`, `${level} ${en} vertebra`];
  if (i > 0) DETAIL_VI[`disc_${key}`] = [`Đĩa đệm ${level}-${LEVELS[i + 1]}`, `Intervertebral disc ${level}-${LEVELS[i + 1]}`];
});
DETAIL_VI.vertebra_c1 = ['Đốt đội (C1)', 'Atlas'];
DETAIL_VI.vertebra_c2 = ['Đốt trục (C2)', 'Axis'];

for (let i = 1; i <= 12; i += 1) {
  DETAIL_VI[`rib_${i}`] = [`Xương sườn ${i}`, `Rib ${i}`];
  if (i <= 7) DETAIL_VI[`costal_cartilage_${i}`] = [`Sụn sườn ${i}`, `Costal cartilage ${i}`];
}

const FINGERS = [['thumb', 'ngón cái', 'thumb'], ['index', 'ngón trỏ', 'index finger'], ['middle', 'ngón giữa', 'middle finger'], ['ring', 'ngón nhẫn', 'ring finger'], ['little', 'ngón út', 'little finger']];
const TOES = [['toe1', 'ngón chân cái', 'big toe'], ['toe2', 'ngón chân II', 'second toe'], ['toe3', 'ngón chân III', 'third toe'], ['toe4', 'ngón chân IV', 'fourth toe'], ['toe5', 'ngón chân út', 'little toe']];
const PHALANX = [['proximal', 'gần'], ['middle', 'giữa'], ['distal', 'xa']];
for (const [digits, bone, boneVi] of [[FINGERS, 'metacarpal', 'bàn tay'], [TOES, 'metatarsal', 'bàn chân']]) {
  digits.forEach(([key, vi, en], i) => {
    DETAIL_VI[`${bone}_${i + 1}`] = [`Xương đốt ${boneVi} ${ROMAN[i]}`, `${bone[0].toUpperCase()}${bone.slice(1)} ${ROMAN[i]}`];
    for (const [part, partVi] of PHALANX) {
      if (i === 0 && part === 'middle') continue;
      DETAIL_VI[`phalanx_${part}_${key}`] = [`Đốt ${partVi} ${vi}`, `${part[0].toUpperCase()}${part.slice(1)} phalanx of ${en}`];
    }
  });
}

const TEETH = [['incisor1', 'Răng cửa giữa', 'central incisor'], ['incisor2', 'Răng cửa bên', 'lateral incisor'], ['canine', 'Răng nanh', 'canine'],
  ['premolar1', 'Răng hàm nhỏ thứ nhất', 'first premolar'], ['premolar2', 'Răng hàm nhỏ thứ hai', 'second premolar'],
  ['molar1', 'Răng hàm lớn thứ nhất', 'first molar'], ['molar2', 'Răng hàm lớn thứ hai', 'second molar']];
for (const [jaw, jawVi] of [['upper', 'trên'], ['lower', 'dưới']]) {
  for (const [key, vi, en] of TEETH) DETAIL_VI[`tooth_${jaw}_${key}`] = [`${vi} ${jawVi}`, `${jaw[0].toUpperCase()}${jaw.slice(1)} ${en}`];
  DETAIL_VI[`gingiva_${jaw}`] = [`Lợi hàm ${jawVi}`, `Gingiva of ${jaw} jaw`];
}

const LIVER = { ii: 'II', iii: 'III', iv: 'IV', v: 'V', vi: 'VI', vii: 'VII', viii: 'VIII', ix: 'IX' };
for (const [key, label] of Object.entries(LIVER)) DETAIL_VI[`liver_${key}`] = [`Hạ phân thùy gan ${label}`, `Liver segment ${label}`];

add(`
ethmoid|Xương sàng|Ethmoid
frontal_bone|Xương trán|Frontal bone
occipital_bone|Xương chẩm|Occipital bone
sphenoid|Xương bướm|Sphenoid
parietal_bone|Xương đỉnh|Parietal bone
temporal_bone|Xương thái dương|Temporal bone
maxilla|Xương hàm trên|Maxilla
palatine_bone|Xương khẩu cái|Palatine bone
vomer|Xương lá mía|Vomer
zygomatic_bone|Xương gò má|Zygomatic bone
nasal_bone|Xương mũi|Nasal bone
inferior_nasal_concha|Xương xoăn mũi dưới|Inferior nasal concha
nasal_cartilages|Sụn mũi|Nasal cartilages
mandible_bone|Xương hàm dưới|Mandible
hyoid|Xương móng|Hyoid bone
thyroid_cartilage|Sụn giáp|Thyroid cartilage
cricoid_cartilage|Sụn nhẫn|Cricoid cartilage
arytenoid_cartilage|Sụn phễu|Arytenoid cartilage
minor_laryngeal_cartilages|Sụn sừng và sụn chêm|Corniculate and cuneiform cartilages
sternum_body|Thân xương ức|Body of sternum
manubrium|Cán xương ức|Manubrium
xiphoid|Mũi ức|Xiphoid process
sacrum|Xương cùng|Sacrum
hip_bone|Xương chậu|Hip bone
tibia|Xương chày|Tibia
fibula|Xương mác|Fibula
interosseous_membrane_leg|Màng gian cốt cẳng chân|Interosseous membrane of leg
radius|Xương quay|Radius
ulna|Xương trụ|Ulna
interosseous_membrane_forearm|Màng gian cốt cẳng tay|Interosseous membrane of forearm
scaphoid|Xương thuyền|Scaphoid
lunate|Xương nguyệt|Lunate
triquetral|Xương tháp|Triquetral
pisiform|Xương đậu|Pisiform
trapezium|Xương thang|Trapezium
trapezoid|Xương thê|Trapezoid
capitate|Xương cả|Capitate
hamate|Xương móc|Hamate
talus|Xương sên|Talus
calcaneus|Xương gót|Calcaneus
navicular|Xương ghe|Navicular
cuboid|Xương hộp|Cuboid
cuneiform_medial|Xương chêm trong|Medial cuneiform
cuneiform_intermediate|Xương chêm giữa|Intermediate cuneiform
cuneiform_lateral|Xương chêm ngoài|Lateral cuneiform
sesamoid_foot|Xương vừng bàn chân|Sesamoid bones of foot
`);

add(`
corpus_callosum|Thể chai|Corpus callosum
superior_parietal_lobule|Tiểu thùy đỉnh trên|Superior parietal lobule
superior_frontal_gyrus|Hồi trán trên|Superior frontal gyrus
middle_frontal_gyrus|Hồi trán giữa|Middle frontal gyrus
inferior_frontal_gyrus|Hồi trán dưới|Inferior frontal gyrus
orbital_gyrus|Các hồi ổ mắt|Orbital gyri
occipital_lobe|Thùy chẩm|Occipital lobe
precentral_gyrus|Hồi trước trung tâm|Precentral gyrus
postcentral_gyrus|Hồi sau trung tâm|Postcentral gyrus
angular_gyrus|Hồi góc|Angular gyrus
supramarginal_gyrus|Hồi trên viền|Supramarginal gyrus
cerebral_white_matter|Chất trắng bán cầu đại não|Cerebral white matter
insula|Thùy đảo|Insula
superior_temporal_gyrus|Hồi thái dương trên|Superior temporal gyrus
middle_temporal_gyrus|Hồi thái dương giữa|Middle temporal gyrus
inferior_temporal_gyrus|Hồi thái dương dưới|Inferior temporal gyrus
cingulate_gyrus|Hồi đai|Cingulate gyrus
fusiform_gyrus|Hồi chẩm thái dương (hồi thoi)|Fusiform gyrus
parahippocampal_gyrus|Hồi cạnh hải mã|Parahippocampal gyrus
thalamus|Đồi thị|Thalamus
hypothalamus|Vùng hạ đồi|Hypothalamus
caudate_nucleus|Nhân đuôi|Caudate nucleus
putamen|Nhân bèo sẫm (putamen)|Putamen
globus_pallidus|Cầu nhạt|Globus pallidus
internal_capsule|Bao trong|Internal capsule
hippocampus|Hồi hải mã|Hippocampus
amygdala|Hạch hạnh nhân|Amygdala
fornix|Vòm não|Fornix
lateral_ventricle|Não thất bên|Lateral ventricle
third_ventricle|Não thất ba|Third ventricle
fourth_ventricle|Não thất bốn|Fourth ventricle
pons|Cầu não|Pons
cerebral_peduncle|Cuống đại não|Cerebral peduncle
midbrain|Trung não|Midbrain
medulla_oblongata|Hành não|Medulla oblongata
superior_colliculus|Gò trên|Superior colliculus
inferior_colliculus|Gò dưới|Inferior colliculus
ventricle_wall|Thành tâm thất|Ventricular wall
left_atrium|Tâm nhĩ trái|Left atrium
right_atrium|Tâm nhĩ phải|Right atrium
mitral_valve|Van hai lá|Mitral valve
tricuspid_valve|Van ba lá|Tricuspid valve
aortic_valve|Van động mạch chủ|Aortic valve
pulmonary_valve|Van động mạch phổi|Pulmonary valve
caudate_lobe|Thùy đuôi (hạ phân thùy I)|Caudate lobe
ascending_colon|Đại tràng lên|Ascending colon
transverse_colon|Đại tràng ngang|Transverse colon
descending_colon|Đại tràng xuống|Descending colon
rectum|Trực tràng|Rectum
taeniae_coli|Dải cơ dọc đại tràng|Taeniae coli
transverse_mesocolon|Mạc treo đại tràng ngang|Transverse mesocolon
duodenum|Tá tràng|Duodenum
jejunum_proximal|Hỗng tràng, đoạn đầu|Proximal jejunum
jejunum_middle|Hỗng tràng, đoạn giữa|Middle jejunum
jejunum_distal|Hỗng tràng, đoạn cuối|Distal jejunum
ileum_proximal|Hồi tràng, đoạn đầu|Proximal ileum
ileum_middle|Hồi tràng, đoạn giữa|Middle ileum
ileum_distal|Hồi tràng, đoạn cuối|Distal ileum
ileocecal_junction|Chỗ nối hồi manh tràng|Ileocecal junction
gallbladder_body|Túi mật|Gallbladder
cystic_duct|Ống túi mật|Cystic duct
bladder_body|Bàng quang|Urinary bladder
urethra|Niệu đạo|Urethra
sublingual_gland|Tuyến dưới lưỡi|Sublingual gland
submandibular_gland|Tuyến dưới hàm|Submandibular gland
thymus_lobe|Thùy tuyến ức|Lobe of thymus
main_bronchus|Phế quản chính|Main bronchus
bronchial_tree|Cây phế quản phân thùy|Segmental bronchial tree
lung_superior_lobe|Thùy trên phổi|Superior lobe of lung
lung_middle_lobe|Thùy giữa phổi|Middle lobe of lung
lung_inferior_lobe|Thùy dưới phổi|Inferior lobe of lung
sclera|Củng mạc|Sclera
choroid|Màng mạch|Choroid
iris|Mống mắt|Iris
lens|Thể thủy tinh|Lens
lacrimal_gland|Tuyến lệ|Lacrimal gland
lacrimal_passage|Đường dẫn lệ và xương lệ|Lacrimal passage and lacrimal bone
levator_palpebrae|Cơ nâng mi trên|Levator palpebrae superioris
superior_rectus|Cơ thẳng trên|Superior rectus
inferior_rectus|Cơ thẳng dưới|Inferior rectus
medial_rectus|Cơ thẳng trong|Medial rectus
lateral_rectus|Cơ thẳng ngoài|Lateral rectus
superior_oblique|Cơ chéo trên|Superior oblique
inferior_oblique|Cơ chéo dưới|Inferior oblique
common_tendinous_ring|Vòng gân chung|Common tendinous ring
tarsal_plates|Sụn mi|Tarsal plates
epiglottis|Nắp thanh quản|Epiglottis
thyroarytenoid|Cơ giáp phễu|Thyro-arytenoid
transverse_arytenoid|Cơ phễu ngang|Transverse arytenoid
oblique_arytenoid|Cơ phễu chéo|Oblique arytenoid
aryepiglotticus|Cơ phễu nắp|Aryepiglotticus
cricothyroid|Cơ nhẫn giáp|Cricothyroid
lateral_cricoarytenoid|Cơ nhẫn phễu bên|Lateral crico-arytenoid
posterior_cricoarytenoid|Cơ nhẫn phễu sau|Posterior crico-arytenoid
conus_elasticus|Nón đàn hồi|Conus elasticus
vocal_ligament|Dây chằng và cơ thanh âm|Vocal ligament and vocalis
laryngeal_ligaments|Màng và dây chằng thanh quản|Laryngeal membranes and ligaments
genioglossus|Cơ cằm lưỡi|Genioglossus
hyoglossus|Cơ móng lưỡi|Hyoglossus
geniohyoid|Cơ cằm móng|Geniohyoid
tongue_body|Thân lưỡi|Body of tongue
palatopharyngeus|Cơ khẩu cái hầu|Palatopharyngeus
stylopharyngeus|Cơ trâm hầu|Stylopharyngeus
salpingopharyngeus|Cơ vòi hầu|Salpingopharyngeus
superior_constrictor|Cơ khít hầu trên|Superior pharyngeal constrictor
middle_constrictor|Cơ khít hầu giữa|Middle pharyngeal constrictor
inferior_constrictor|Cơ khít hầu dưới|Inferior pharyngeal constrictor
tensor_veli_palatini|Cơ căng màn khẩu cái|Tensor veli palatini
levator_veli_palatini|Cơ nâng màn khẩu cái|Levator veli palatini
uvular_muscle|Cơ lưỡi gà|Uvular muscle
pharyngeal_raphe|Đường đan hầu và dây chằng quanh hầu|Pharyngeal raphe and ligaments
glans_penis|Quy đầu|Glans penis
corpus_cavernosum|Vật hang|Corpus cavernosum
corpus_spongiosum|Vật xốp|Corpus spongiosum
deferent_duct|Ống dẫn tinh|Deferent duct
seminal_vesicle|Túi tinh|Seminal vesicle
epididymis|Mào tinh|Epididymis
testis|Tinh hoàn|Testis
optic_nerve|Thần kinh thị giác (dây II)|Optic nerve
optic_chiasm|Giao thoa thị giác|Optic chiasm
optic_tract|Dải thị giác|Optic tract
oculomotor_nerve|Thần kinh vận nhãn (dây III)|Oculomotor nerve
trochlear_nerve|Thần kinh ròng rọc (dây IV)|Trochlear nerve
ophthalmic_nerve|Thần kinh mắt (V1)|Ophthalmic nerve
frontal_nerve|Thần kinh trán và các nhánh|Frontal nerve and branches
nasociliary_nerve|Thần kinh mũi mi và các nhánh|Nasociliary nerve and branches
lacrimal_nerve|Thần kinh lệ|Lacrimal nerve
ciliary_ganglion|Hạch mi và thần kinh mi ngắn|Ciliary ganglion and short ciliary nerves
brachial_plexus_roots|Các rễ đám rối cánh tay|Roots of brachial plexus
brachial_plexus_superior_trunk|Thân trên đám rối cánh tay|Superior trunk of brachial plexus
brachial_plexus_middle_trunk|Thân giữa đám rối cánh tay|Middle trunk of brachial plexus
brachial_plexus_inferior_trunk|Thân dưới đám rối cánh tay|Inferior trunk of brachial plexus
brachial_plexus_posterior_cord|Bó sau đám rối cánh tay|Posterior cord of brachial plexus
suprascapular_nerve|Thần kinh trên vai|Suprascapular nerve
dorsal_scapular_nerve|Thần kinh lưng vai|Dorsal scapular nerve
long_thoracic_nerve|Thần kinh ngực dài|Long thoracic nerve
thoracodorsal_nerve|Thần kinh ngực lưng|Thoracodorsal nerve
pectoral_nerves|Các thần kinh ngực trong và ngoài|Medial and lateral pectoral nerves
subscapular_nerves|Các thần kinh dưới vai|Subscapular nerves
axillary_nerve|Thần kinh nách|Axillary nerve
musculocutaneous_nerve|Thần kinh cơ bì|Musculocutaneous nerve
median_nerve|Thần kinh giữa|Median nerve
ulnar_nerve|Thần kinh trụ|Ulnar nerve
radial_nerve|Thần kinh quay|Radial nerve
medial_cutaneous_nerves_of_arm|Các thần kinh bì trong cánh tay và cẳng tay|Medial cutaneous nerves of arm and forearm
femoral_nerve|Thần kinh đùi|Femoral nerve
saphenous_nerve|Thần kinh hiển|Saphenous nerve
obturator_nerve|Thần kinh bịt|Obturator nerve
lateral_femoral_cutaneous_nerve|Thần kinh bì đùi ngoài|Lateral femoral cutaneous nerve
posterior_femoral_cutaneous_nerve|Thần kinh bì đùi sau|Posterior femoral cutaneous nerve
superior_gluteal_nerve|Thần kinh mông trên|Superior gluteal nerve
pudendal_nerve|Thần kinh thẹn|Pudendal nerve
sciatic_nerve|Thần kinh ngồi|Sciatic nerve
tibial_nerve|Thần kinh chày|Tibial nerve
common_fibular_nerve|Thần kinh mác chung|Common fibular nerve
deep_fibular_nerve|Thần kinh mác sâu|Deep fibular nerve
superficial_fibular_nerve|Thần kinh mác nông|Superficial fibular nerve
sural_nerve|Thần kinh bắp chân|Sural nerve
medial_plantar_nerve|Thần kinh gan chân trong|Medial plantar nerve
lateral_plantar_nerve|Thần kinh gan chân ngoài|Lateral plantar nerve
intercostal_nerves|Các thần kinh liên sườn|Intercostal nerves
spinal_nerve_roots|Các rễ và hạch thần kinh sống|Spinal nerve roots and ganglia
sympathetic_trunk|Thân giao cảm|Sympathetic trunk
iliohypogastric_nerve|Thần kinh chậu hạ vị|Iliohypogastric nerve
ilioinguinal_nerve|Thần kinh chậu bẹn|Ilio-inguinal nerve
genitofemoral_nerve|Thần kinh sinh dục đùi|Genitofemoral nerve
spinal_cord_lower|Tủy sống (đoạn cổ, ngực, thắt lưng)|Spinal cord (cervical to lumbar)
cauda_equina|Đuôi ngựa|Cauda equina
olfactory_nerve|Thần kinh khứu giác (dây I)|Olfactory nerve
trigeminal_nerve|Thần kinh sinh ba (dây V)|Trigeminal nerve
maxillary_nerve|Thần kinh hàm trên (V2)|Maxillary nerve
mandibular_nerve|Thần kinh hàm dưới (V3)|Mandibular nerve
abducens_nerve|Thần kinh vận nhãn ngoài (dây VI)|Abducens nerve
facial_nerve|Thần kinh mặt (dây VII)|Facial nerve
vestibulocochlear_nerve|Thần kinh tiền đình ốc tai (dây VIII)|Vestibulocochlear nerve
glossopharyngeal_nerve|Thần kinh lưỡi hầu (dây IX)|Glossopharyngeal nerve
vagus_nerve|Thần kinh lang thang (dây X)|Vagus nerve
accessory_nerve|Thần kinh phụ (dây XI)|Accessory nerve
hypoglossal_nerve|Thần kinh hạ thiệt (dây XII)|Hypoglossal nerve
`);

add(`
ascending_aorta|Động mạch chủ lên|Ascending aorta
aortic_arch|Cung động mạch chủ|Arch of aorta
thoracic_aorta|Động mạch chủ ngực|Descending thoracic aorta
abdominal_aorta|Động mạch chủ bụng|Abdominal aorta
brachiocephalic_trunk|Thân cánh tay đầu|Brachiocephalic trunk
subclavian_artery|Động mạch dưới đòn|Subclavian artery
axillary_artery|Động mạch nách|Axillary artery
internal_thoracic_artery|Động mạch ngực trong|Internal thoracic artery
lateral_thoracic_artery|Động mạch ngực ngoài|Lateral thoracic artery
thoracoacromial_artery|Động mạch cùng vai ngực|Thoraco-acromial artery
subscapular_artery|Động mạch dưới vai và các nhánh|Subscapular artery and branches
intercostal_arteries|Các động mạch liên sườn sau|Posterior intercostal arteries
inferior_phrenic_artery|Động mạch hoành dưới|Inferior phrenic artery
brachial_artery|Động mạch cánh tay|Brachial artery
deep_brachial_artery|Động mạch cánh tay sâu|Deep brachial artery
radial_artery|Động mạch quay|Radial artery
ulnar_artery|Động mạch trụ|Ulnar artery
interosseous_arteries|Các động mạch gian cốt cẳng tay|Interosseous arteries of forearm
palmar_arches|Các cung động mạch gan tay|Palmar arterial arches
common_carotid|Động mạch cảnh chung|Common carotid artery
internal_carotid|Động mạch cảnh trong|Internal carotid artery
external_carotid_artery|Động mạch cảnh ngoài|External carotid artery
facial_artery|Động mạch mặt|Facial artery
superficial_temporal_artery|Động mạch thái dương nông|Superficial temporal artery
occipital_artery|Động mạch chẩm|Occipital artery
vertebral_artery|Động mạch đốt sống|Vertebral artery
basilar_artery|Động mạch nền|Basilar artery
middle_cerebral_artery|Động mạch não giữa và các nhánh|Middle cerebral artery and branches
anterior_cerebral_artery|Động mạch não trước và các nhánh|Anterior cerebral artery and branches
posterior_cerebral_artery|Động mạch não sau và các nhánh|Posterior cerebral artery and branches
cerebellar_arteries|Các động mạch tiểu não|Cerebellar arteries
ophthalmic_artery|Động mạch mắt|Ophthalmic artery
right_coronary_artery|Động mạch vành phải|Right coronary artery
anterior_interventricular_artery|Động mạch gian thất trước|Anterior interventricular artery
circumflex_artery|Động mạch mũ và thân chung vành trái|Circumflex and left main coronary artery
cardiac_veins|Các tĩnh mạch tim|Cardiac veins
celiac_trunk|Động mạch thân tạng|Celiac trunk
splenic_artery|Động mạch lách|Splenic artery
hepatic_artery|Động mạch gan và các nhánh|Hepatic artery and branches
gastric_arteries|Các động mạch vị|Gastric arteries
pancreatic_arteries|Các động mạch tụy và tá tràng|Pancreatic and duodenal arteries
renal_artery|Động mạch thận|Renal artery
superior_mesenteric_artery|Động mạch mạc treo tràng trên và các nhánh|Superior mesenteric artery and branches
inferior_mesenteric_artery|Động mạch mạc treo tràng dưới và các nhánh|Inferior mesenteric artery and branches
lumbar_vessels|Các mạch thắt lưng|Lumbar vessels
epigastric_vessels|Các mạch thượng vị|Epigastric vessels
testicular_artery|Động mạch tinh hoàn|Testicular artery
ovarian_artery|Động mạch buồng trứng|Ovarian artery
common_iliac_artery|Động mạch chậu chung|Common iliac artery
external_iliac_artery|Động mạch chậu ngoài|External iliac artery
internal_iliac_artery|Động mạch chậu trong|Internal iliac artery
femoral_artery|Động mạch đùi|Femoral artery
femoral_perforating_arteries|Các động mạch xuyên và mũ đùi|Perforating and circumflex femoral arteries
popliteal_artery|Động mạch khoeo|Popliteal artery
genicular_arteries|Các động mạch gối|Genicular arteries
anterior_tibial_artery|Động mạch chày trước|Anterior tibial artery
posterior_tibial_artery|Động mạch chày sau|Posterior tibial artery
foot_arteries|Các động mạch bàn chân|Arteries of foot
inferior_vena_cava|Tĩnh mạch chủ dưới|Inferior vena cava
azygos_veins|Hệ tĩnh mạch đơn|Azygos and hemiazygos veins
intercostal_veins|Các tĩnh mạch liên sườn|Intercostal veins
brachiocephalic_vein|Tĩnh mạch cánh tay đầu|Brachiocephalic vein
subclavian_vein|Tĩnh mạch dưới đòn|Subclavian vein
axillary_vein|Tĩnh mạch nách và các nhánh|Axillary vein and tributaries
internal_jugular_vein|Tĩnh mạch cảnh trong|Internal jugular vein
external_jugular_vein|Tĩnh mạch cảnh ngoài|External jugular vein
anterior_jugular_vein|Tĩnh mạch cảnh trước|Anterior jugular vein
superior_sagittal_sinus|Xoang tĩnh mạch dọc trên|Superior sagittal sinus
inferior_sagittal_sinus|Xoang tĩnh mạch dọc dưới|Inferior sagittal sinus
straight_sinus|Xoang tĩnh mạch thẳng|Straight sinus
occipital_sinus|Xoang tĩnh mạch chẩm|Occipital sinus
transverse_sinus|Xoang tĩnh mạch ngang|Transverse sinus
sigmoid_sinus|Xoang tĩnh mạch xích ma|Sigmoid sinus
cavernous_sinus|Xoang tĩnh mạch hang|Cavernous sinus
intercavernous_sinuses|Các xoang gian hang|Intercavernous sinuses
superior_petrosal_sinus|Xoang tĩnh mạch đá trên|Superior petrosal sinus
inferior_petrosal_sinus|Xoang tĩnh mạch đá dưới|Inferior petrosal sinus
hepatic_veins|Các tĩnh mạch gan|Hepatic veins
portal_vein|Tĩnh mạch cửa và các nhánh|Portal vein and branches
splenic_vein|Tĩnh mạch lách|Splenic vein
superior_mesenteric_vein|Tĩnh mạch mạc treo tràng trên và các nhánh|Superior mesenteric vein and tributaries
inferior_mesenteric_vein|Tĩnh mạch mạc treo tràng dưới và các nhánh|Inferior mesenteric vein and tributaries
gastric_veins|Các tĩnh mạch vị|Gastric veins
renal_vein|Tĩnh mạch thận|Renal vein
testicular_vein|Tĩnh mạch tinh hoàn|Testicular vein
ovarian_vein|Tĩnh mạch buồng trứng|Ovarian vein
common_iliac_vein|Tĩnh mạch chậu chung|Common iliac vein
external_iliac_vein|Tĩnh mạch chậu ngoài|External iliac vein
internal_iliac_vein|Tĩnh mạch chậu trong và các nhánh|Internal iliac vein and tributaries
cephalic_vein|Tĩnh mạch đầu|Cephalic vein
basilic_vein|Tĩnh mạch nền|Basilic vein
median_cubital_vein|Tĩnh mạch giữa khuỷu|Median cubital vein
median_antebrachial_vein|Tĩnh mạch giữa cẳng tay|Median antebrachial vein
radial_vein|Tĩnh mạch quay|Radial vein
ulnar_vein|Tĩnh mạch trụ|Ulnar vein
brachial_vein|Tĩnh mạch cánh tay|Brachial vein
hand_veins|Các tĩnh mạch bàn tay|Veins of hand
femoral_vein|Tĩnh mạch đùi|Femoral vein
deep_femoral_vein|Tĩnh mạch đùi sâu và mũ đùi|Deep femoral and circumflex femoral veins
great_saphenous_vein|Tĩnh mạch hiển lớn|Great saphenous vein
small_saphenous_vein|Tĩnh mạch hiển bé|Small saphenous vein
popliteal_vein|Tĩnh mạch khoeo và gối|Popliteal and genicular veins
anterior_tibial_vein|Tĩnh mạch chày trước|Anterior tibial vein
posterior_tibial_vein|Tĩnh mạch chày sau|Posterior tibial vein
fibular_vein|Tĩnh mạch mác|Fibular vein
foot_veins|Các tĩnh mạch bàn chân|Veins of foot
pulmonary_trunk|Thân động mạch phổi|Pulmonary trunk
pulmonary_artery|Động mạch phổi|Pulmonary artery
pulmonary_veins|Các tĩnh mạch phổi|Pulmonary veins
segmental_pulmonary_arteries|Các động mạch phân thùy phổi|Segmental pulmonary arteries
segmental_pulmonary_veins|Các tĩnh mạch phân thùy phổi|Segmental pulmonary veins
glenoid_labrum|Sụn viền ổ chảo|Glenoid labrum
shoulder_capsule|Bao khớp vai|Capsule of shoulder joint
superior_glenohumeral_ligament|Dây chằng ổ chảo cánh tay trên|Superior glenohumeral ligament
middle_glenohumeral_ligament|Dây chằng ổ chảo cánh tay giữa|Middle glenohumeral ligament
inferior_glenohumeral_ligament|Dây chằng ổ chảo cánh tay dưới|Inferior glenohumeral ligament
coracohumeral_ligament|Dây chằng quạ cánh tay|Coracohumeral ligament
transverse_humeral_ligament|Dây chằng ngang cánh tay|Transverse humeral ligament
coracoacromial_ligament|Dây chằng cùng vai quạ|Coraco-acromial ligament
acromioclavicular_ligament|Dây chằng cùng vai đòn|Acromioclavicular ligament
conoid_ligament|Dây chằng nón (quạ đòn)|Conoid ligament
trapezoid_ligament|Dây chằng thang (quạ đòn)|Trapezoid ligament
superior_transverse_scapular_ligament|Dây chằng ngang vai trên|Superior transverse scapular ligament
sternoclavicular_disc|Đĩa khớp ức đòn|Articular disc of sternoclavicular joint
anterior_sternoclavicular_ligament|Dây chằng ức đòn trước|Anterior sternoclavicular ligament
posterior_sternoclavicular_ligament|Dây chằng ức đòn sau|Posterior sternoclavicular ligament
costoclavicular_ligament|Dây chằng sườn đòn|Costoclavicular ligament
interclavicular_ligament|Dây chằng gian đòn|Interclavicular ligament
elbow_capsule|Bao khớp khuỷu|Capsule of elbow joint
annular_ligament_of_radius|Dây chằng vòng quay|Annular ligament of radius
radial_collateral_ligament_of_elbow|Dây chằng bên quay khớp khuỷu|Radial collateral ligament of elbow
ulnar_collateral_ligament_of_elbow|Dây chằng bên trụ khớp khuỷu|Ulnar collateral ligament of elbow
extensor_retinaculum_of_wrist|Mạc giữ gân duỗi cổ tay|Extensor retinaculum of wrist
wrist_capsule|Bao khớp cổ tay|Capsule of wrist joint
wrist_disc|Đĩa khớp quay trụ dưới|Articular disc of distal radio-ulnar joint
dorsal_radiocarpal_ligament|Dây chằng quay cổ tay mu tay|Dorsal radiocarpal ligament
radial_collateral_ligament_of_wrist|Dây chằng bên quay cổ tay|Radial collateral ligament of wrist
ulnar_collateral_ligament_of_wrist|Dây chằng bên trụ cổ tay|Ulnar collateral ligament of wrist
palmar_radiocarpal_ligament|Dây chằng quay cổ tay gan tay|Palmar radiocarpal ligament
palmar_ulnocarpal_ligament|Dây chằng trụ cổ tay gan tay|Palmar ulnocarpal ligament
radiate_carpal_ligament|Dây chằng cổ tay tia|Radiate carpal ligament
dorsal_intercarpal_ligaments|Dây chằng gian cổ tay mu tay|Dorsal intercarpal ligaments
carpometacarpal_ligaments|Dây chằng cổ tay đốt bàn tay|Carpometacarpal ligaments
deep_transverse_metacarpal_ligament|Dây chằng ngang sâu đốt bàn tay|Deep transverse metacarpal ligament
collateral_metacarpophalangeal_ligaments|Dây chằng bên khớp đốt bàn ngón tay|Collateral metacarpophalangeal ligaments
collateral_interphalangeal_ligaments_of_hand|Dây chằng bên khớp gian đốt ngón tay|Collateral interphalangeal ligaments of hand
palmar_interphalangeal_ligaments|Dây chằng gan ngón tay|Palmar interphalangeal ligaments
acetabular_labrum|Sụn viền ổ cối|Acetabular labrum
hip_capsule|Bao khớp háng|Capsule of hip joint
iliofemoral_ligament|Dây chằng chậu đùi|Iliofemoral ligament
pubofemoral_ligament|Dây chằng mu đùi|Pubofemoral ligament
ischiofemoral_ligament|Dây chằng ngồi đùi|Ischiofemoral ligament
ligament_of_head_of_femur|Dây chằng chỏm đùi|Ligament of head of femur
transverse_acetabular_ligament|Dây chằng ngang ổ cối|Transverse acetabular ligament
sacrotuberous_ligament|Dây chằng cùng ụ ngồi|Sacrotuberous ligament
sacrospinous_ligament|Dây chằng cùng gai ngồi|Sacrospinous ligament
iliolumbar_ligament|Dây chằng chậu thắt lưng|Iliolumbar ligament
anterior_sacroiliac_ligament|Dây chằng cùng chậu trước|Anterior sacro-iliac ligament
posterior_sacroiliac_ligament|Dây chằng cùng chậu sau|Posterior sacro-iliac ligament
interosseous_sacroiliac_ligament|Dây chằng cùng chậu gian cốt|Interosseous sacro-iliac ligament
obturator_membrane|Màng bịt|Obturator membrane
inguinal_ligament|Dây chằng bẹn|Inguinal ligament
pubic_symphysis_disc|Đĩa gian mu|Interpubic disc
superior_pubic_ligament|Dây chằng mu trên|Superior pubic ligament
inferior_pubic_ligament|Dây chằng mu dưới|Inferior pubic ligament
anterior_cruciate_ligament|Dây chằng chéo trước|Anterior cruciate ligament
posterior_cruciate_ligament|Dây chằng chéo sau|Posterior cruciate ligament
medial_meniscus|Sụn chêm trong|Medial meniscus
lateral_meniscus|Sụn chêm ngoài|Lateral meniscus
tibial_collateral_ligament|Dây chằng bên chày|Tibial collateral ligament
fibular_collateral_ligament|Dây chằng bên mác|Fibular collateral ligament
transverse_ligament_of_knee|Dây chằng ngang gối|Transverse ligament of knee
oblique_popliteal_ligament|Dây chằng khoeo chéo|Oblique popliteal ligament
arcuate_popliteal_ligament|Dây chằng khoeo cung|Arcuate popliteal ligament
knee_capsule|Bao khớp gối|Capsule of knee joint
infrapatellar_fat_pad|Đệm mỡ dưới bánh chè|Infrapatellar fat pad
fibular_head_ligaments|Dây chằng chỏm mác|Ligaments of fibular head
anterior_tibiofibular_ligament|Dây chằng chày mác trước|Anterior tibiofibular ligament
posterior_tibiofibular_ligament|Dây chằng chày mác sau|Posterior tibiofibular ligament
anterior_talofibular_ligament|Dây chằng sên mác trước|Anterior talofibular ligament
calcaneofibular_ligament|Dây chằng gót mác|Calcaneofibular ligament
posterior_talofibular_ligament|Dây chằng sên mác sau|Posterior talofibular ligament
deltoid_ligament|Dây chằng delta (bên trong cổ chân)|Deltoid ligament
talocalcaneal_interosseous_ligament|Dây chằng sên gót gian cốt|Talocalcaneal interosseous ligament
superior_extensor_retinaculum_of_ankle|Mạc giữ gân duỗi trên|Superior extensor retinaculum of ankle
inferior_extensor_retinaculum_of_ankle|Mạc giữ gân duỗi dưới|Inferior extensor retinaculum of ankle
flexor_retinaculum_of_ankle|Mạc giữ gân gấp cổ chân|Flexor retinaculum of ankle
superior_fibular_retinaculum|Mạc giữ gân mác trên|Superior fibular retinaculum
plantar_calcaneonavicular_ligament|Dây chằng gót thuyền gan chân (lò xo)|Plantar calcaneonavicular ligament
plantar_calcaneocuboid_ligament|Dây chằng gót hộp gan chân|Plantar calcaneocuboid ligament
bifurcate_ligament|Dây chằng chẻ đôi|Bifurcate ligament
talonavicular_ligament|Dây chằng sên thuyền|Talonavicular ligament
tarsometatarsal_ligaments|Dây chằng cổ chân đốt bàn chân|Tarsometatarsal ligaments
deep_transverse_metatarsal_ligament|Dây chằng ngang sâu đốt bàn chân|Deep transverse metatarsal ligament
collateral_metatarsophalangeal_ligaments|Dây chằng bên khớp đốt bàn ngón chân|Collateral metatarsophalangeal ligaments
collateral_interphalangeal_ligaments_of_foot|Dây chằng bên khớp gian đốt ngón chân|Collateral interphalangeal ligaments of foot
temporomandibular_disc|Đĩa khớp thái dương hàm|Articular disc of temporomandibular joint
temporomandibular_capsule|Bao khớp thái dương hàm|Capsule of temporomandibular joint
lateral_temporomandibular_ligament|Dây chằng thái dương hàm ngoài|Lateral ligament of temporomandibular joint
stylomandibular_ligament|Dây chằng trâm hàm|Stylomandibular ligament
sphenomandibular_ligament|Dây chằng bướm hàm|Sphenomandibular ligament
stylohyoid_ligament|Dây chằng trâm móng|Stylohyoid ligament
anterior_longitudinal_ligament|Dây chằng dọc trước|Anterior longitudinal ligament
posterior_longitudinal_ligament|Dây chằng dọc sau|Posterior longitudinal ligament
ligamenta_flava|Dây chằng vàng|Ligamenta flava
interspinous_ligaments|Dây chằng gian gai|Interspinous ligaments
supraspinous_ligament|Dây chằng trên gai|Supraspinous ligament
nuchal_ligament|Dây chằng gáy|Nuchal ligament
intertransverse_ligaments|Dây chằng gian mỏm ngang|Intertransverse ligaments
radiate_ligaments_of_rib_heads|Dây chằng tia chỏm sườn|Radiate ligaments of heads of ribs
costotransverse_ligaments|Dây chằng sườn ngang|Costotransverse ligaments
`);

// Nhóm giải phẫu chuẩn cho 16 tên lưới bị tách sang nhiều nhóm trong body-*.glb (tên trùng thứ 17 là fibular_vein_r, xử lý riêng trong correctMeshKey).
export const CANONICAL_GROUP = {
  azygos_veins: 'veins_thorax',
  cardiac_veins: 'coronary_arteries',
  right_coronary_artery: 'coronary_arteries',
  inferior_phrenic_artery_r: 'arteries_abdomen',
  superior_mesenteric_artery: 'arteries_abdomen',
  inferior_mesenteric_artery: 'arteries_abdomen',
  gastric_arteries: 'arteries_abdomen',
  hepatic_artery: 'arteries_abdomen',
  portal_vein: 'veins_abdomen',
  inferior_mesenteric_vein: 'veins_abdomen',
  lumbar_vessels: 'veins_abdomen',
  femoral_perforating_arteries_l: 'arteries_leg_l',
  femoral_perforating_arteries_r: 'arteries_leg_r',
  deep_femoral_vein_l: 'veins_leg_l',
  deep_femoral_vein_r: 'veins_leg_r',
  pharyngeal_raphe: 'pharynx',
};

const SWAPPED_LR = new Map([
  ['middle_constrictor', null],
  ['lateral_temporomandibular_ligament', 'jaw_joint'],
]);
const SIDE_AXIS_EPS = 0.002; // mét: bỏ qua lưới nằm sát đường giữa

// Sửa tên/nhóm khi nạp GLB: hai cặp bị đảo trái/phải trong nguồn (tự dừng nếu GLB mới đã sửa),
// mảnh tĩnh mạch đùi trái đặt nhầm tên fibular_vein_r trong veins_leg_l, và các tên trùng giữa nhiều nhóm.
export function correctMeshKey(meshName, groupKey, centerX = 0) {
  if (meshName === 'fibular_vein_r' && groupKey === 'veins_leg_l') {
    return { key: 'veins_leg_other_l', groupKey: 'veins_leg_l' };
  }
  const [base, side] = splitSide(meshName);
  if (side && SWAPPED_LR.has(base)) {
    const wrongSide = (side === 'r' && centerX > SIDE_AXIS_EPS) || (side === 'l' && centerX < -SIDE_AXIS_EPS);
    if (wrongSide) {
      const fixedSide = side === 'l' ? 'r' : 'l';
      const parentBase = SWAPPED_LR.get(base);
      return {
        key: `${base}_${fixedSide}`,
        groupKey: parentBase ? `${parentBase}_${fixedSide}` : groupKey,
      };
    }
  }
  const canonical = CANONICAL_GROUP[meshName];
  return { key: meshName, groupKey: canonical || groupKey };
}

const SIDE_VI = { l: 'trái', r: 'phải' };
const splitSide = (key) => key.match(/^(.+)_([lr])$/)?.slice(1) || [key, ''];
const REST = '_other';   // phần còn lại của một nhóm sau khi đã tách các bộ phận có tên riêng
export const isRestKey = (key) => splitSide(key)[0].endsWith(REST);
export const isMuscleKey = (key) => splitSide(key)[0] in MUSCLE_VI;
// Khóa của một bộ phận riêng nằm trong nhóm (một cơ, một đốt sống, một động mạch...).
export const isUnitKey = (key) => {
  const [base] = splitSide(key);
  return base in MUSCLE_VI || base in DETAIL_VI || base.endsWith(REST);
};

// Bộ phận chỉ có ở một giới, để ô tìm ở Khám phá gợi ý đổi cơ thể.
export const ONLY_IN_SEX = {
  female: ['uterus', 'vagina', 'fallopian_tubes', 'ovary_l', 'breast_l'],
  male: ['prostate', 'testis', 'epididymis', 'seminal_vesicle', 'deferent_duct', 'glans_penis', 'corpus_cavernosum'],
};
export const partNames = (key) => (DETAIL_VI[key] || [PART_VI[key], key.replace(/_l$/, '').replaceAll('_', ' ')]).map((name) => name.replace(/ \((trái|phải)\)$/, ''));

// Hay được tìm nhưng mô hình 3D không có.
export const NOT_IN_MODEL = ['tuyến giáp', 'tuyến cận giáp', 'xương cụt'];

// Gỡ dấu tiếng Việt để tìm kiếm không phân biệt dấu ("co nguc" khớp "Cơ ngực").
// Tên gọi khác hay gặp trong giáo trình, đổi về cách gọi dùng trong MedFai ở cả nội dung lẫn từ khóa.
const SYNONYMS = [['gian suon', 'lien suon'], ['phe vi', 'lang thang'], ['khop hong', 'khop hang'], ['mong giua', 'mong nho']];

// Tên quen gọi hằng ngày -> tên dùng trong MedFai, chung cho ô tìm của Study, Khám phá và mèo bác sĩ.
// Chỉ đổi khi gõ đúng cả cụm: "cơ bụng" là cơ thành bụng, còn "cơ bụng chân" giữ nguyên.
const FAMILIAR = {
  'lách': ['lá lách'],
  'dạ dày': ['bao tử'],
  'tim': ['cơ tim', 'quả tim', 'trái tim'],
  'gan': ['lá gan'],
  'phổi': ['lá phổi', 'buồng phổi'],
  'thận': ['quả thận', 'trái thận', 'trái cật', 'quả cật'],
  'bàng quang': ['bọng đái', 'bóng đái'],
  'tử cung': ['dạ con'],
  'hầu': ['cuống họng', 'cổ họng', 'họng'],
  'phế quản': ['cuống phổi'],
  'cơ delta': ['cơ tam giác', 'cơ đen ta'],
  'cơ thành bụng': ['cơ bụng'],
  'cơ thẳng bụng': ['cơ sáu múi', 'cơ 6 múi'],
  'cơ thang': ['cơ cầu vai'],
  'cơ lưng rộng': ['cơ xô'],
  'cơ nhị đầu cánh tay': ['bắp tay', 'cơ bắp tay', 'cơ chuột', 'con chuột', 'cơ hai đầu', 'cơ 2 đầu'],
  'xương đòn': ['xương quai xanh'],
  'xương cùng': ['xương cùng cụt'],
  'xương chày': ['xương ống chân', 'xương ống quyển'],
  'xương bánh chè': ['xương đầu gối'],
  'xương hàm dưới': ['xương quai hàm'],
  'cột sống': ['xương sống'],
  'gân gót': ['gân achilles', 'gân asin', 'gót achilles'],
  'van hai lá': ['van 2 lá'],
  'van ba lá': ['van 3 lá'],
  'hạch bạch huyết': ['hạch', 'nổi hạch', 'hạch lympho'],
};

// "tuỵ" và "tụy", "hoà" và "hòa" là một: đưa dấu thanh về cách đặt dùng trong MedFai ("tụy", "hòa").
const TONE_PAIRS = [['oà', 'òa'], ['oá', 'óa'], ['oả', 'ỏa'], ['oã', 'õa'], ['oạ', 'ọa'], ['oè', 'òe'], ['oé', 'óe'], ['oẻ', 'ỏe'], ['oẽ', 'õe'], ['oẹ', 'ọe'],
  ['uỳ', 'ùy'], ['uý', 'úy'], ['uỷ', 'ủy'], ['uỹ', 'ũy'], ['uỵ', 'ụy']];
const TONE_MAP = new Map(TONE_PAIRS);
const TONE_WORD_RE = new RegExp(`(^|[^qQ])(${TONE_PAIRS.map(([from]) => from).join('|')})(?!\\p{L})`, 'gu');
export const oldToneMarks = (text) => String(text ?? '').normalize('NFC').replace(TONE_WORD_RE, (_, before, pair) => before + TONE_MAP.get(pair));

const bareWords = (text) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replaceAll('đ', 'd');
const FAMILIAR_BY_NAME = new Map(Object.entries(FAMILIAR).flatMap(([name, others]) => others.map((other) => [other, name])));
const FAMILIAR_BY_BARE = new Map([...FAMILIAR_BY_NAME].map(([other, name]) => [bareWords(other), bareWords(name)]));

export function familiarName(typed) {
  const text = oldToneMarks(typed).toLowerCase().replace(/\s+/g, ' ').trim();
  // Gõ không dấu thì trả về tên không dấu, để các bước sau vẫn biết người dùng không gõ dấu.
  return FAMILIAR_BY_NAME.get(text) || (bareWords(text) === text ? FAMILIAR_BY_BARE.get(text) : undefined) || oldToneMarks(typed);
}
export const familiarNamesOf = (name) => FAMILIAR[name.toLowerCase()] || [];

export function normalizeSearchText(str) {
  const text = String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .trim();
  return SYNONYMS.reduce((out, [from, to]) => out.replaceAll(from, to), text);
}

export function formatAnatomyInfo(key, entry) {
  const systemKey = entry?.system || 'organs';
  const systemMeta = SYSTEM_META[systemKey] || { label: systemKey };
  const enName = entry?.label || key.replace(/_/g, ' ');
  const viName = PART_VI[key] || enName;
  const categoryVi = CATEGORY_VI[entry?.category] || systemMeta.label;
  return {
    key,
    viName,
    enName,
    systemKey,
    systemVi: systemMeta.label,
    categoryVi,
    searchHaystack: normalizeSearchText(`${viName} ${enName} ${systemMeta.label} ${categoryVi}`),
  };
}

// Thông tin của một bộ phận riêng; groupInfo là nhóm chứa nó, nên tìm theo tên nhóm vẫn ra từng bộ phận.
export function formatUnitInfo(key, groupInfo) {
  const [base, side] = splitSide(key);
  const rest = base.endsWith(REST);
  const [name, latin] = rest ? [`${groupInfo.viName}, phần khác`, `${groupInfo.enName}, other parts`] : MUSCLE_VI[base] || DETAIL_VI[base];
  return {
    ...groupInfo,
    key,
    viName: side && !rest ? `${name} (${SIDE_VI[side]})` : name,
    enName: latin,
    groupKey: groupInfo.key,
    groupVi: groupInfo.viName,
    searchHaystack: `${normalizeSearchText(`${name} ${latin}`)} ${groupInfo.searchHaystack}`,
  };
}
