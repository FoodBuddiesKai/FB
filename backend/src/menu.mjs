// Menu shared with the iOS app (ios/FoodBudies/Model/Menu.swift keeps the same IDs, order and cent prices).
// The basket is sent as an array of quantities in exactly this order.
export const MENU = [
  ["meal", "Pub Buffet 定制盒饭", 500, "food"],
  ["shrimp", "Shrimp Fried Rice", 1000, "food"],
  ["pandan-lunch", "Pandan Chicken Lunch Set", 2750, "food"],
  ["pandan", "Pandan Chicken Set", 2108, "food"],
  ["curry", "Curry Tofu Casserole Set", 1731, "food"],
  ["niangpi", "Lanzhou-Style Niangpi", 1636, "food"],
  ["roujiamo", "Niangpi & Pork Roujiamo Set", 2607, "food"],
  ["purple-tea", "Da Hong Pao Soy & Purple Rice Meal Tea", 954, "drink"],
  ["osmanthus", "Osmanthus Fermented-Rice Jelly Milk Tea", 900, "drink"],
  ["jasmine", "Jasmine Triple-Fruit Tea", 1009, "drink"]
];

// Pickup points for the run, by index. The basket sends `stop` as one of these indices.
export const STOPS = ["Coffman Union", "Northrop Mall", "Superblock"];

export const CAMPUS = "umn";
export const RUN = "umn-afternoon";
export const DELIVERY_CENTS = 5000;
export const PREPAID_FEE_CENTS = 500;
export const MINIMUM_PEOPLE = 10;
