// Từ điển giải phẫu tiếng Việt cho 147 cấu trúc trong open-anatomy-3d (dùng chung cho Guessing và Study).

export const SYSTEM_ORDER = ['skin', 'muscles', 'skeleton', 'organs', 'vessels', 'nerves', 'joints'];

export const SYSTEM_META = {
  skin: { label: 'Da', short: 'Lớp ngoài cùng', defaultVisible: true, explodeRank: 1.35 },
  muscles: { label: 'Hệ cơ', short: 'Cơ vân & cơ vận động', defaultVisible: true, explodeRank: 1.0 },
  skeleton: { label: 'Hệ xương', short: 'Bộ khung xương', defaultVisible: true, explodeRank: 0.45 },
  organs: { label: 'Nội tạng', short: 'Cơ quan bên trong', defaultVisible: true, explodeRank: 0.25 },
  vessels: { label: 'Mạch máu', short: 'Động mạch & tĩnh mạch', defaultVisible: true, explodeRank: 0.65 },
  nerves: { label: 'Thần kinh', short: 'Tủy sống & dây thần kinh', defaultVisible: true, explodeRank: 0.35 },
  joints: { label: 'Khớp', short: 'Điểm khớp vận động', defaultVisible: false, explodeRank: 0.55 },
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

// Tên tiếng Việt chuẩn y khoa cho toàn bộ 147 khóa của open-anatomy-3d@0.1.0/catalog.json.
export const PART_VI = {
  // Khớp (12)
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

  // Hệ cơ (41)
  abdominal_muscles: 'Cơ thành bụng',
  back_muscles_l: 'Nhóm cơ lưng (trái)',
  back_muscles_r: 'Nhóm cơ lưng (phải)',
  calf_l: 'Cơ bắp chân (trái)',
  calf_r: 'Cơ bắp chân (phải)',
  chest_muscles_l: 'Cơ ngực (trái)',
  chest_muscles_r: 'Cơ ngực (phải)',
  deltoid_l: 'Cơ delta vai (trái)',
  deltoid_r: 'Cơ delta vai (phải)',
  diaphragm: 'Cơ hoành',
  foot_muscles_l: 'Nhóm cơ bàn chân (trái)',
  foot_muscles_r: 'Nhóm cơ bàn chân (phải)',
  forearm_muscles_l: 'Nhóm cơ cẳng tay (trái)',
  forearm_muscles_r: 'Nhóm cơ cẳng tay (phải)',
  gluteal_l: 'Nhóm cơ mông (trái)',
  gluteal_r: 'Nhóm cơ mông (phải)',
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
  quadriceps_l: 'Cơ tứ đầu đùi (trái)',
  quadriceps_r: 'Cơ tứ đầu đùi (phải)',
  rotator_cuff_l: 'Cơ chóp xoay vai (trái)',
  rotator_cuff_r: 'Cơ chóp xoay vai (phải)',
  shin_muscles_l: 'Nhóm cơ cẳng chân trước (trái)',
  shin_muscles_r: 'Nhóm cơ cẳng chân trước (phải)',
  shoulder_muscles_l: 'Nhóm cơ đai vai (trái)',
  shoulder_muscles_r: 'Nhóm cơ đai vai (phải)',
  trapezius_l: 'Cơ thang (trái)',
  trapezius_r: 'Cơ thang (phải)',
  upper_arm_muscles_l: 'Nhóm cơ cánh tay (trái)',
  upper_arm_muscles_r: 'Nhóm cơ cánh tay (phải)',

  // Hệ thần kinh (2)
  cranial_nerves: 'Dây thần kinh sọ & thị giác',
  spinal_cord: 'Tủy sống',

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

  // Hệ xương (27)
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

  // Mạch máu (23)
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

// Gỡ dấu tiếng Việt để tìm kiếm không phân biệt dấu ("co nguc" khớp "Cơ ngực").
export function normalizeSearchText(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .trim();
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
